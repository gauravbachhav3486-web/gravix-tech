import uuid
from pathlib import Path

from django.conf import settings
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from doctors.services import REQUIRED_VERIFICATION_STATUS, get_doctor
from GravixHealth.permissions import IsPatientActor
from patients.services import (
    check_doctor_consent,
    get_patient_profile,
    resolve_active_patient,
    resolve_patient_for_actor,
)
from super_admin.services import record_audit_log

from .models import AdvisedLabTest, MedicalReport
from .serializers import (
    AdvisedLabTestCreateSerializer,
    AdvisedLabTestSerializer,
    DoctorReviewSerializer,
    MedicalReportSerializer,
    ReportUploadSerializer,
    ReportVerifySerializer,
)
from .services import (
    RegenerationLimitExceeded,
    UploadValidationError,
    create_advised_test,
    create_patient_report,
    doctor_can_access_patient,
    generate_educational_summary,
    review_report,
    verify_report,
)


def _current_patient(request, patient_id=None):
    """Resolve the acting patient, honouring ``X-Active-Patient-Id``."""
    if patient_id is not None:
        actor = request.demo_actor or {}
        patient = resolve_patient_for_actor(patient_id, actor.get('profile_id'))
    else:
        patient = resolve_active_patient(request)
    if patient is None or not patient.is_active:
        raise PermissionDenied('Active patient profile is required')
    return patient


def _verified_doctor(request):
    doctor = get_doctor(request.demo_actor.get('profile_id'))
    if (
        doctor is None
        or not doctor.is_active
        or doctor.verification_status != REQUIRED_VERIFICATION_STATUS
    ):
        raise PermissionDenied('Verified active doctor profile is required')
    return doctor


def _require_report_owner(request, report):
    actor = request.demo_actor
    if actor.get('role') != 'PATIENT' or actor.get('profile_id') != report.patient_id:
        raise PermissionDenied('Only the owning patient may perform this action')


def _require_doctor_report_access(request, report):
    doctor = _verified_doctor(request)
    if not doctor_can_access_patient(report.patient_id, doctor):
        raise PermissionDenied('Active patient consent is required')
    return doctor


def _audit_download(request, report):
    actor = request.demo_actor
    record_audit_log(
        actor.get('email') or actor.get('profile_id') or actor.get('role'),
        actor.get('role', 'SYSTEM'),
        'REPORT_FILE_DOWNLOADED',
        'MedicalReport',
        {'report_id': str(report.id)},
    )


class ReportListView(APIView):
    def get(self, request):
        actor = request.demo_actor
        if actor.get('role') == 'PATIENT':
            patient = _current_patient(request, request.query_params.get('patient_id'))
            reports = MedicalReport.objects.filter(
                patient=patient,
            ).select_related('patient', 'reviewed_by')
        elif actor.get('role') == 'DOCTOR':
            patient_id = request.query_params.get('patient_id')
            if not patient_id:
                return Response(
                    {'detail': 'patient_id is required for doctor report listing'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                patient_uuid = uuid.UUID(patient_id)
            except (TypeError, ValueError):
                return Response(
                    {'detail': 'patient_id must be a valid UUID'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            doctor = _verified_doctor(request)
            patient = get_patient_profile(patient_uuid)
            if patient is None:
                return Response({'detail': 'Patient not found'}, status=404)
            if not doctor_can_access_patient(patient.id, doctor):
                raise PermissionDenied('Active patient consent is required')
            reports = MedicalReport.objects.filter(
                patient=patient,
            ).select_related('patient', 'reviewed_by')
        else:
            raise PermissionDenied('Clinical report access is not available')

        return Response(MedicalReportSerializer(reports, many=True).data)


class ReportUploadView(APIView):
    permission_classes = [IsPatientActor]

    def post(self, request):
        patient = _current_patient(request)
        serializer = ReportUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        advised_test = None
        advised_test_id = data.get('advised_test_id')
        if advised_test_id:
            advised_test = AdvisedLabTest.objects.filter(
                id=advised_test_id,
                patient=patient,
            ).first()
            if advised_test is None:
                return Response(
                    {'detail': 'Advised test not found for this patient'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            report = create_patient_report(
                patient,
                title=data['title'],
                report_type=data['report_type'],
                uploaded_file=data['file'],
                external_lab_link=data.get('external_lab_link', ''),
                advised_test=advised_test,
                actor_id=request.demo_actor.get('email'),
            )
        except UploadValidationError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            MedicalReportSerializer(report).data,
            status=status.HTTP_201_CREATED,
        )


class ReportFileView(APIView):
    def get(self, request, report_id):
        report = get_object_or_404(MedicalReport, pk=report_id)
        actor = request.demo_actor

        if actor.get('role') == 'PATIENT':
            active_patient = _current_patient(request)
            if active_patient.id != report.patient_id:
                raise PermissionDenied('Report file access denied')
        elif actor.get('role') == 'DOCTOR':
            doctor = _verified_doctor(request)
            if not doctor_can_access_patient(report.patient_id, doctor):
                raise PermissionDenied('Report file access denied')
        else:
            raise PermissionDenied('Report file access denied')

        try:
            file_path = Path(report.file.path).resolve()
        except Exception:
            return Response({'detail': 'File not found'}, status=404)

        vault_root = (Path(settings.MEDIA_ROOT) / 'vault').resolve()
        if not file_path.is_relative_to(vault_root) or not file_path.is_file():
            return Response({'detail': 'File not found'}, status=404)

        _audit_download(request, report)
        return FileResponse(
            open(file_path, 'rb'),
            content_type=report.mime_type,
            as_attachment=True,
            filename=f'{report.id}{file_path.suffix}',
        )


class ReportRegenerateAIView(APIView):
    def post(self, request, report_id):
        report = get_object_or_404(MedicalReport, pk=report_id)
        _require_report_owner(request, report)
        try:
            generate_educational_summary(
                report,
                is_regeneration=True,
                actor_id=request.demo_actor.get('email'),
                actor_role='PATIENT',
            )
        except RegenerationLimitExceeded:
            return Response(
                {'detail': 'AI regeneration limit reached (maximum 2)'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        return Response(MedicalReportSerializer(report).data)


class ReportDoctorReviewView(APIView):
    def patch(self, request, report_id):
        report = get_object_or_404(MedicalReport, pk=report_id)
        doctor = _require_doctor_report_access(request, report)
        serializer = DoctorReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        report = review_report(
            report,
            doctor,
            ai_summary=serializer.validated_data.get('ai_summary'),
            doctor_clinical_note=serializer.validated_data.get(
                'doctor_clinical_note'
            ),
            actor_id=request.demo_actor.get('email'),
        )
        return Response(MedicalReportSerializer(report).data)


class ReportVerifyView(APIView):
    def post(self, request, report_id):
        report = get_object_or_404(MedicalReport, pk=report_id)
        doctor = _require_doctor_report_access(request, report)
        serializer = ReportVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        report = verify_report(
            report,
            doctor,
            ai_summary=serializer.validated_data.get('ai_summary'),
            doctor_verification_note=serializer.validated_data.get(
                'doctor_verification_note'
            ),
            actor_id=request.demo_actor.get('email'),
        )
        return Response(MedicalReportSerializer(report).data)


class AdvisedLabTestView(APIView):
    def get(self, request):
        actor = request.demo_actor
        if actor.get('role') == 'PATIENT':
            patient = _current_patient(request)
            tests = AdvisedLabTest.objects.filter(
                patient=patient,
                status=AdvisedLabTest.Status.PENDING,
            ).select_related('patient', 'doctor', 'linked_report')
        elif actor.get('role') == 'DOCTOR':
            doctor = _verified_doctor(request)
            tests = AdvisedLabTest.objects.filter(
                doctor=doctor,
            ).select_related('patient', 'doctor', 'linked_report')
            patient_id = request.query_params.get('patient_id')
            if patient_id:
                try:
                    patient_uuid = uuid.UUID(patient_id)
                except (TypeError, ValueError):
                    return Response(
                        {'detail': 'patient_id must be a valid UUID'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if not doctor_can_access_patient(patient_uuid, doctor):
                    raise PermissionDenied('Active patient consent is required')
                tests = tests.filter(patient_id=patient_uuid)
        else:
            raise PermissionDenied('Advised test access is not available')

        return Response(AdvisedLabTestSerializer(tests, many=True).data)

    def post(self, request):
        actor = request.demo_actor
        if actor.get('role') != 'DOCTOR':
            raise PermissionDenied('Only a verified doctor may advise a lab test')

        doctor = _verified_doctor(request)
        serializer = AdvisedLabTestCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        patient = get_patient_profile(data['patient_id'])
        if patient is None:
            return Response({'detail': 'Patient not found'}, status=404)
        if not doctor_can_access_patient(patient.id, doctor):
            raise PermissionDenied('Active patient consent is required')

        advised_test = create_advised_test(
            patient,
            doctor,
            data['test_name'],
            actor_id=request.demo_actor.get('email'),
        )
        return Response(
            AdvisedLabTestSerializer(advised_test).data,
            status=status.HTTP_201_CREATED,
        )
