from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from doctors.models import ClinicStaff, ClinicWorkspace
from doctors.services import REQUIRED_VERIFICATION_STATUS, get_doctor
from GravixHealth.permissions import IsPatientActor
from patients.services import (
    check_doctor_consent,
    get_patient_profile,
    resolve_active_patient,
)
from reports_ai.services import doctor_can_access_patient, patient_has_reports
from super_admin.services import record_audit_log

from .models import (
    ConsultationSlot,
    DigitalPrescription,
    DoctorFavoriteMedicine,
    EmergencyAccessSession,
    generate_opd_token,
)
from .serializers import (
    ConsultationBookSerializer,
    ConsultationConfirmPaymentSerializer,
    ConsultationRefundRequestSerializer,
    ConsultationRefundSettleSerializer,
    ConsultationSlotSerializer,
    ConsultationStatusSerializer,
    ConsultationUpiSubmitSerializer,
    DigitalPrescriptionSerializer,
    DoctorFavoriteMedicineSerializer,
    EmergencyUnlockSerializer,
    MedicineSearchResultSerializer,
    PrescriptionIssueSerializer,
    PrescriptionVoidSerializer,
    RefundResolveSerializer,
)
from .services import (
    EmergencyAccessError,
    InvalidConsultationTransition,
    MissingEmergencyPatient,
    advance_consultation_state,
    emergency_session_is_expired,
    emergency_session_payload,
    escalate_stale_refunds,
    generate_rx_pdf_bytes,
    issue_prescription,
    mark_prescription_voided,
    search_international_medicines,
    search_medicines,
    unlock_emergency_profile,
    verify_rx_integrity,
)


def _current_patient(request):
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


def _active_staff(request):
    email = request.demo_actor.get('email') or ''
    staff = (
        ClinicStaff.objects.select_related('user', 'clinic_workspace')
        .filter(
            user__email__iexact=email,
            is_active=True,
            user__is_active=True,
            clinic_workspace__is_active=True,
        )
        .first()
    )
    if staff is None:
        raise PermissionDenied('Active clinic receptionist profile is required')
    return staff


def _audit(request, action_type, resource_type, metadata):
    actor = request.demo_actor
    record_audit_log(
        actor.get('email') or actor.get('profile_id') or actor.get('role'),
        actor.get('role', 'SYSTEM'),
        action_type,
        resource_type,
        metadata,
    )


class ConsultationQueueView(APIView):
    def get(self, request):
        actor = request.demo_actor
        if actor.get('role') == 'PATIENT':
            patient = _current_patient(request)
            slots = ConsultationSlot.objects.filter(
                patient=patient,
            ).select_related('patient', 'doctor')
        elif actor.get('role') == 'DOCTOR':
            doctor = _verified_doctor(request)
            slots = ConsultationSlot.objects.filter(
                doctor=doctor,
                slot_time__date=timezone.localdate(),
            ).select_related('patient', 'doctor')
        elif actor.get('role') == 'RECEPTIONIST':
            staff = _active_staff(request)
            slots = ConsultationSlot.objects.filter(
                doctor=staff.clinic_workspace.doctor,
                slot_time__date=timezone.localdate(),
            ).select_related('patient', 'doctor')
        else:
            raise PermissionDenied('Consultation queue access is not available')

        return Response(ConsultationSlotSerializer(slots, many=True).data)


class ConsultationBookView(APIView):
    permission_classes = [IsPatientActor]

    @transaction.atomic
    def post(self, request):
        patient = _current_patient(request)
        serializer = ConsultationBookSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        doctor = get_doctor(data['doctor_id'])
        if doctor is None:
            return Response(
                {'detail': 'Doctor not found'},
                status=status.HTTP_404_NOT_FOUND,
            )
        if (
            not doctor.is_active
            or doctor.verification_status != REQUIRED_VERIFICATION_STATUS
        ):
            return Response(
                {'detail': 'Doctor is not available for booking'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        booking_mode = data['booking_mode']
        slot_time = data.get('slot_time')
        if booking_mode == ConsultationSlot.BookingMode.CLINIC_QR_WALKIN or slot_time is None:
            slot_time = timezone.now()

        amount = data.get('amount_inr')
        if amount is None:
            amount = doctor.consultation_fee or 300

        token_number = generate_opd_token(doctor, slot_time)
        slot = ConsultationSlot.objects.create(
            patient=patient,
            doctor=doctor,
            token_number=token_number,
            booking_mode=booking_mode,
            consultation_mode=data['consultation_mode'],
            slot_time=slot_time,
            duration_mins=data['duration_mins'],
            has_uploaded_report=patient_has_reports(patient.id),
            payment_status=ConsultationSlot.PaymentStatus.PENDING,
            payment_mode=data['payment_mode'],
            fee_amount=int(amount),
            amount_inr=amount,
        )
        _audit(
            request,
            'CONSULTATION_BOOKED',
            'ConsultationSlot',
            {
                'slot_id': str(slot.id),
                'doctor_id': str(doctor.id),
                'booking_mode': booking_mode,
                'consultation_mode': slot.consultation_mode,
                'duration_mins': slot.duration_mins,
            },
        )
        return Response(
            ConsultationSlotSerializer(slot).data,
            status=status.HTTP_201_CREATED,
        )


class ConsultationSubmitUpiView(APIView):
    permission_classes = [IsPatientActor]

    @transaction.atomic
    def post(self, request, consultation_id):
        patient = _current_patient(request)
        slot = get_object_or_404(ConsultationSlot, pk=consultation_id)
        if slot.patient_id != patient.id:
            raise PermissionDenied('You may submit UPI details only for your appointment')

        if slot.payment_status in {
            ConsultationSlot.PaymentStatus.PAID,
            ConsultationSlot.PaymentStatus.SETTLED,
            ConsultationSlot.PaymentStatus.REFUNDED,
        }:
            return Response(
                {'detail': 'This appointment payment is already finalised'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ConsultationUpiSubmitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        utr_number = serializer.validated_data['utr_number']

        if (
            ConsultationSlot.objects.filter(utr_number=utr_number)
            .exclude(pk=slot.pk)
            .exists()
        ):
            return Response(
                {'detail': 'This UTR has already been submitted for another visit'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        slot.payment_mode = ConsultationSlot.PaymentMode.UPI
        slot.payment_status = (
            ConsultationSlot.PaymentStatus.UPI_VERIFICATION_PENDING
        )
        slot.utr_number = utr_number
        slot.save(
            update_fields=[
                'payment_mode',
                'payment_status',
                'utr_number',
            ]
        )
        _audit(
            request,
            'CONSULTATION_UPI_SUBMITTED',
            'ConsultationSlot',
            {
                'slot_id': str(slot.id),
                'doctor_id': str(slot.doctor_id),
                'fee_amount': slot.fee_amount,
                'utr_last4': utr_number[-4:],
            },
        )
        return Response(ConsultationSlotSerializer(slot).data)


class ConsultationConfirmPaymentView(APIView):
    @transaction.atomic
    def post(self, request, consultation_id):
        role = request.demo_actor.get('role')
        if role == 'DOCTOR':
            doctor = _verified_doctor(request)
            slot = get_object_or_404(ConsultationSlot, pk=consultation_id)
            if slot.doctor_id != doctor.id:
                raise PermissionDenied(
                    'Doctors may confirm payments only for their own clinic'
                )
            actor_id = request.demo_actor.get('email') or doctor.email
            actor_role = 'DOCTOR'
            collector_name = doctor.full_name
        elif role == 'RECEPTIONIST':
            staff = _active_staff(request)
            slot = get_object_or_404(ConsultationSlot, pk=consultation_id)
            if slot.doctor_id != staff.clinic_workspace.doctor_id:
                raise PermissionDenied(
                    'Receptionists may confirm payments only for the assigned clinic'
                )
            if staff.desk_takeover_by_doctor:
                raise PermissionDenied(
                    'The doctor has temporarily taken over the front desk. '
                    'Payment collection is paused.'
                )
            actor_id = request.demo_actor.get('email') or staff.user.email
            actor_role = 'RECEPTIONIST'
            collector_name = staff.staff_name
        else:
            raise PermissionDenied('Only clinic staff may confirm payments')

        if slot.payment_status == ConsultationSlot.PaymentStatus.PAID:
            return Response(ConsultationSlotSerializer(slot).data)
        if slot.payment_status in {
            ConsultationSlot.PaymentStatus.SETTLED,
            ConsultationSlot.PaymentStatus.REFUNDED,
        }:
            return Response(
                {'detail': 'Finalised payments cannot be reconfirmed'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ConsultationConfirmPaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        payment_mode = data.get('payment_mode', slot.payment_mode)
        utr_number = (data.get('utr_number') or slot.utr_number or '').strip()

        if payment_mode == ConsultationSlot.PaymentMode.UPI:
            if not utr_number:
                return Response(
                    {'detail': 'A 12-digit UTR number is required for UPI payments'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if (
                ConsultationSlot.objects.filter(utr_number=utr_number)
                .exclude(pk=slot.pk)
                .exists()
            ):
                return Response(
                    {'detail': 'This UTR has already been submitted for another visit'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            utr_number = None

        paid_at = timezone.now()
        slot.payment_mode = payment_mode
        slot.utr_number = utr_number
        slot.payment_status = ConsultationSlot.PaymentStatus.PAID
        slot.payment_confirmed_at = paid_at
        slot.payment_confirmed_by = actor_id
        slot.collected_by = collector_name[:254]
        slot.paid_at = paid_at
        slot.save(
            update_fields=[
                'payment_mode',
                'utr_number',
                'payment_status',
                'payment_confirmed_at',
                'payment_confirmed_by',
                'collected_by',
                'paid_at',
            ]
        )
        _audit(
            request,
            'CONSULTATION_PAYMENT_CONFIRMED',
            'ConsultationSlot',
            {
                'slot_id': str(slot.id),
                'doctor_id': str(slot.doctor_id),
                'payment_mode': slot.payment_mode,
                'fee_amount': slot.fee_amount,
                'utr_last4': slot.utr_number[-4:] if slot.utr_number else '',
                'confirmed_by_role': actor_role,
                'collected_by': slot.collected_by,
                'paid_at': slot.paid_at.isoformat(),
            },
        )
        return Response(ConsultationSlotSerializer(slot).data)


class ConsultationRequestRefundView(APIView):
    permission_classes = [IsPatientActor]

    @transaction.atomic
    def post(self, request, consultation_id):
        patient = _current_patient(request)
        slot = get_object_or_404(ConsultationSlot, pk=consultation_id)
        if slot.patient_id != patient.id:
            raise PermissionDenied(
                'You may request a refund only for your own appointment'
            )

        if slot.queue_status == ConsultationSlot.QueueStatus.COMPLETED:
            return Response(
                {'detail': 'Completed consultations are not eligible for a refund.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if slot.payment_status not in {
            ConsultationSlot.PaymentStatus.PAID,
            ConsultationSlot.PaymentStatus.UPI_VERIFICATION_PENDING,
        }:
            return Response(
                {'detail': 'Only a paid appointment can be refunded.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if slot.refund_status in {
            ConsultationSlot.RefundStatus.REQUESTED,
            ConsultationSlot.RefundStatus.ESCALATED,
        }:
            return Response(
                {'detail': 'A refund request is already in progress.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if slot.refund_status == ConsultationSlot.RefundStatus.REFUNDED:
            return Response(
                {'detail': 'This appointment has already been refunded.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ConsultationRefundRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        slot.refund_status = ConsultationSlot.RefundStatus.REQUESTED
        slot.refund_reason = data['refund_reason']
        slot.patient_refund_upi = data['patient_refund_upi']
        slot.refund_requested_at = timezone.now()
        slot.refund_settled_at = None
        slot.save(
            update_fields=[
                'refund_status',
                'refund_reason',
                'patient_refund_upi',
                'refund_requested_at',
                'refund_settled_at',
            ]
        )
        _audit(
            request,
            'REFUND_REQUESTED',
            'ConsultationSlot',
            {
                'slot_id': str(slot.id),
                'doctor_id': str(slot.doctor_id),
                'fee_amount': slot.fee_amount,
                'refund_reason': slot.refund_reason,
            },
        )
        return Response(ConsultationSlotSerializer(slot).data)


class ConsultationRefundSettleView(APIView):
    @transaction.atomic
    def post(self, request, consultation_id):
        role = request.demo_actor.get('role')
        slot = get_object_or_404(ConsultationSlot, pk=consultation_id)
        if role == 'DOCTOR':
            doctor = _verified_doctor(request)
            if slot.doctor_id != doctor.id:
                raise PermissionDenied(
                    'Doctors may settle refunds only for their own clinic'
                )
            actor_role = 'DOCTOR'
        elif role == 'RECEPTIONIST':
            staff = _active_staff(request)
            if slot.doctor_id != staff.clinic_workspace.doctor_id:
                raise PermissionDenied(
                    'Receptionists may settle refunds only for the assigned clinic'
                )
            if staff.desk_takeover_by_doctor:
                raise PermissionDenied(
                    'The doctor has temporarily taken over the front desk. '
                    'Refund settlement is paused.'
                )
            actor_role = 'RECEPTIONIST'
        else:
            raise PermissionDenied('Only clinic staff may settle refunds')

        if slot.refund_status not in {
            ConsultationSlot.RefundStatus.REQUESTED,
            ConsultationSlot.RefundStatus.ESCALATED,
        }:
            return Response(
                {'detail': 'No pending refund request exists for this appointment.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = ConsultationRefundSettleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        refund_utr = serializer.validated_data['refund_utr']
        if slot.utr_number and refund_utr == slot.utr_number:
            return Response(
                {'detail': 'Refund UTR must differ from the original payment UTR.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if (
            ConsultationSlot.objects.filter(refund_utr=refund_utr)
            .exclude(pk=slot.pk)
            .exists()
        ):
            return Response(
                {'detail': 'This refund UTR has already been used for another refund.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        slot.refund_status = ConsultationSlot.RefundStatus.REFUNDED
        slot.refund_utr = refund_utr
        slot.refund_settled_at = timezone.now()
        slot.save(
            update_fields=[
                'refund_status',
                'refund_utr',
                'refund_settled_at',
            ]
        )
        _audit(
            request,
            'REFUND_SETTLED',
            'ConsultationSlot',
            {
                'slot_id': str(slot.id),
                'doctor_id': str(slot.doctor_id),
                'fee_amount': slot.fee_amount,
                'refund_utr_last4': refund_utr[-4:],
                'settled_by_role': actor_role,
            },
        )
        return Response(ConsultationSlotSerializer(slot).data)


class ConsultationRefundListView(APIView):
    def get(self, request):
        role = request.demo_actor.get('role')
        if role == 'DOCTOR':
            doctor = _verified_doctor(request)
        elif role == 'RECEPTIONIST':
            doctor = _active_staff(request).clinic_workspace.doctor
        else:
            raise PermissionDenied('Refund requests are available to clinic staff only')

        slots = ConsultationSlot.objects.filter(
            doctor=doctor,
            refund_status__in=[
                ConsultationSlot.RefundStatus.REQUESTED,
                ConsultationSlot.RefundStatus.ESCALATED,
            ],
        ).select_related('patient', 'doctor')
        escalate_stale_refunds(
            ConsultationSlot.objects.filter(
                doctor=doctor,
                refund_status=ConsultationSlot.RefundStatus.REQUESTED,
            )
        )
        slots = slots.order_by('refund_requested_at')
        return Response(ConsultationSlotSerializer(slots, many=True).data)


class ConsultationDailyLedgerView(APIView):
    def get(self, request):
        role = request.demo_actor.get('role')
        if role == 'DOCTOR':
            doctor = _verified_doctor(request)
        elif role == 'RECEPTIONIST':
            doctor = _active_staff(request).clinic_workspace.doctor
        else:
            raise PermissionDenied('Daily collections are available to clinic staff only')

        slots = ConsultationSlot.objects.filter(
            doctor=doctor,
            slot_time__date=timezone.localdate(),
        )
        escalate_stale_refunds(slots)
        paid_statuses = [
            ConsultationSlot.PaymentStatus.PAID,
            ConsultationSlot.PaymentStatus.SETTLED,
            ConsultationSlot.PaymentStatus.SIMULATED_PAID,
            ConsultationSlot.PaymentStatus.CONSULT_COMPLETED,
        ]
        pending_statuses = [
            ConsultationSlot.PaymentStatus.PENDING,
            ConsultationSlot.PaymentStatus.UPI_VERIFICATION_PENDING,
            ConsultationSlot.PaymentStatus.CREATED,
        ]
        paid_slots = slots.filter(payment_status__in=paid_statuses)
        cash_collected = (
            paid_slots.filter(payment_mode=ConsultationSlot.PaymentMode.CASH)
            .aggregate(total=Sum('fee_amount'))
            .get('total')
            or 0
        )
        upi_collected = (
            paid_slots.filter(payment_mode=ConsultationSlot.PaymentMode.UPI)
            .aggregate(total=Sum('fee_amount'))
            .get('total')
            or 0
        )
        pending_amount = (
            slots.filter(payment_status__in=pending_statuses)
            .aggregate(total=Sum('fee_amount'))
            .get('total')
            or 0
        )
        refunded_amount = (
            slots.filter(
                refund_status=ConsultationSlot.RefundStatus.REFUNDED,
            )
            .aggregate(total=Sum('fee_amount'))
            .get('total')
            or 0
        )
        net_collection = int(cash_collected) + int(upi_collected) - int(
            refunded_amount
        )
        return Response(
            {
                'date': timezone.localdate().isoformat(),
                'total_appointments': slots.count(),
                'cash_collected': int(cash_collected),
                'upi_collected': int(upi_collected),
                'refunded_amount': int(refunded_amount),
                'net_collection': net_collection,
                'pending_amount': int(pending_amount),
                'upi_pending_count': slots.filter(
                    payment_status=(
                        ConsultationSlot.PaymentStatus.UPI_VERIFICATION_PENDING
                    )
                ).count(),
            }
        )


class ConsultationStatusView(APIView):
    @transaction.atomic
    def patch(self, request, slot_id):
        slot = get_object_or_404(ConsultationSlot, pk=slot_id)
        role = request.demo_actor.get('role')
        if role == 'DOCTOR':
            doctor = _verified_doctor(request)
            if slot.doctor_id != doctor.id:
                raise PermissionDenied('Only the owning doctor may update queue status')
            actor_id = request.demo_actor.get('email') or doctor.email
        elif role == 'RECEPTIONIST':
            staff = _active_staff(request)
            if slot.doctor_id != staff.clinic_workspace.doctor_id:
                raise PermissionDenied('Receptionist may update only the assigned clinic queue')
            actor_id = request.demo_actor.get('email') or staff.user.email
        else:
            raise PermissionDenied('Only clinic staff may update queue status')

        serializer = ConsultationStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            slot = advance_consultation_state(
                slot,
                serializer.validated_data['status'],
                actor_id=actor_id,
            )
        except InvalidConsultationTransition as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(ConsultationSlotSerializer(slot).data)


class PrescriptionListView(APIView):
    def get(self, request):
        actor = request.demo_actor
        if actor.get('role') == 'PATIENT':
            patient = _current_patient(request)
            prescriptions = DigitalPrescription.objects.filter(
                patient=patient,
            ).select_related('patient', 'doctor')
        elif actor.get('role') == 'DOCTOR':
            doctor = _verified_doctor(request)
            prescriptions = DigitalPrescription.objects.filter(
                doctor=doctor,
            ).select_related('patient', 'doctor')
            patient_id = request.query_params.get('patient_id')
            if patient_id:
                prescriptions = prescriptions.filter(patient_id=patient_id)
        else:
            raise PermissionDenied('Prescription access is not available')

        status_value = (request.query_params.get('status') or '').upper()
        if status_value in DigitalPrescription.Status.values:
            prescriptions = prescriptions.filter(status=status_value)

        return Response(
            DigitalPrescriptionSerializer(prescriptions, many=True).data
        )


class PrescriptionIssueView(APIView):
    @transaction.atomic
    def post(self, request):
        if request.demo_actor.get('role') != 'DOCTOR':
            raise PermissionDenied('Only a verified doctor may issue a prescription')

        doctor = _verified_doctor(request)
        serializer = PrescriptionIssueSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        patient = get_patient_profile(data['patient_id'])
        if patient is None or not patient.is_active:
            return Response(
                {'detail': 'Active patient not found'},
                status=status.HTTP_404_NOT_FOUND,
            )

        if not check_doctor_consent(patient.id, doctor.id):
            raise PermissionDenied('Active patient consent is required')

        consultation = None
        consultation_id = data.get('consultation_id')
        if consultation_id:
            consultation = ConsultationSlot.objects.filter(
                id=consultation_id,
                patient=patient,
                doctor=doctor,
            ).first()
            if consultation is None:
                return Response(
                    {'detail': 'Consultation slot not found for this doctor/patient'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            rx = issue_prescription(
                patient=patient,
                doctor=doctor,
                medical_system=data['medical_system'],
                symptoms=data.get('symptoms'),
                medicines=data.get('medicines'),
                advised_tests=data.get('advised_tests'),
                clinical_notes=data.get('clinical_notes', ''),
                patient_weight_kg=data.get('patient_weight_kg'),
                consultation=consultation,
                actor_id=request.demo_actor.get('email') or doctor.email,
            )
        except (IntegrityError, Exception):
            return Response(
                {'detail': 'Unable to issue prescription right now. Please try again.'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response(
            DigitalPrescriptionSerializer(rx).data,
            status=status.HTTP_201_CREATED,
        )


class PrescriptionDetailView(APIView):
    def get(self, request, rx_id):
        rx = get_object_or_404(
            DigitalPrescription.objects.select_related('patient', 'doctor'),
            pk=rx_id,
        )
        actor = request.demo_actor
        if actor.get('role') == 'PATIENT':
            if actor.get('profile_id') != rx.patient_id:
                raise PermissionDenied('Prescription access denied')
        elif actor.get('role') == 'DOCTOR':
            doctor = _verified_doctor(request)
            if (
                doctor.id != rx.doctor_id
                and not doctor_can_access_patient(rx.patient_id, doctor)
            ):
                raise PermissionDenied('Prescription access denied')
        else:
            raise PermissionDenied('Prescription access denied')
        return Response(DigitalPrescriptionSerializer(rx).data)

    def put(self, request, rx_id):
        get_object_or_404(DigitalPrescription, pk=rx_id)
        raise PermissionDenied(
            'Signed prescriptions are immutable. Void and issue a revised Rx.'
        )

    def patch(self, request, rx_id):
        get_object_or_404(DigitalPrescription, pk=rx_id)
        raise PermissionDenied(
            'Signed prescriptions are immutable. Void and issue a revised Rx.'
        )


class PrescriptionVoidView(APIView):
    @transaction.atomic
    def post(self, request, rx_id):
        if request.demo_actor.get('role') != 'DOCTOR':
            raise PermissionDenied('Only the issuing doctor may void a prescription')
        doctor = _verified_doctor(request)
        rx = get_object_or_404(
            DigitalPrescription.objects.select_related(
                'patient',
                'doctor',
                'consultation',
            ),
            pk=rx_id,
        )
        if rx.doctor_id != doctor.id:
            raise PermissionDenied('Only the issuing doctor may void this prescription')

        serializer = PrescriptionVoidSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        revised_data = data.get('revised_prescription')

        revised_rx = None
        if revised_data:
            if str(revised_data['patient_id']) != str(rx.patient_id):
                return Response(
                    {'detail': 'A revised prescription must use the same patient'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not check_doctor_consent(rx.patient_id, doctor.id):
                raise PermissionDenied('Active patient consent is required')
            consultation = rx.consultation
            if revised_data.get('consultation_id'):
                consultation = ConsultationSlot.objects.filter(
                    id=revised_data['consultation_id'],
                    patient=rx.patient,
                    doctor=doctor,
                ).first()
                if consultation is None:
                    return Response(
                        {'detail': 'Consultation slot not found for this doctor/patient'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            revised_rx = issue_prescription(
                patient=rx.patient,
                doctor=doctor,
                medical_system=revised_data['medical_system'],
                symptoms=revised_data.get('symptoms'),
                medicines=revised_data.get('medicines'),
                advised_tests=revised_data.get('advised_tests'),
                clinical_notes=revised_data.get('clinical_notes', ''),
                patient_weight_kg=revised_data.get('patient_weight_kg'),
                consultation=consultation,
                actor_id=request.demo_actor.get('email') or doctor.email,
            )

        try:
            rx = mark_prescription_voided(
                rx,
                data['void_reason'],
                superseded_by=revised_rx,
                actor_id=request.demo_actor.get('email') or doctor.email,
            )
        except ValueError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            {
                'prescription': DigitalPrescriptionSerializer(rx).data,
                'revised_prescription': DigitalPrescriptionSerializer(
                    revised_rx
                ).data
                if revised_rx
                else None,
            }
        )


class MedicineSearchView(APIView):
    def get(self, request):
        if request.demo_actor.get('role') != 'DOCTOR':
            raise PermissionDenied('Medicine catalog access is for verified doctors')
        doctor = _verified_doctor(request)
        mode = (request.query_params.get('mode') or 'IN_CLINIC').upper()
        if mode not in {'IN_CLINIC', 'ONLINE'}:
            return Response(
                {'detail': 'mode must be IN_CLINIC or ONLINE'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            limit = int(request.query_params.get('limit') or 12)
        except (TypeError, ValueError):
            limit = 12
        limit = max(1, min(limit, 20))
        query = request.query_params.get('q', '')
        medicines = search_medicines(
            doctor=doctor,
            query=query,
            mode=mode,
            limit=limit,
        )
        payload = list(
            MedicineSearchResultSerializer(
                medicines,
                many=True,
                context={'mode': mode},
            ).data
        )
        include_international = str(
            request.query_params.get('international') or ''
        ).strip().lower() in {'1', 'true', 'yes'}
        if include_international:
            seen = {str(item.get('brand_name', '')).lower() for item in payload}
            for item in search_international_medicines(query, limit=limit):
                key = str(item.get('brand_name', '')).lower()
                if key not in seen:
                    payload.append(item)
                    seen.add(key)
        return Response(payload[:limit])


class FavoriteMedicineView(APIView):
    def get(self, request):
        if request.demo_actor.get('role') != 'DOCTOR':
            raise PermissionDenied('Favorite medicines are doctor-only')
        doctor = _verified_doctor(request)
        favorites = DoctorFavoriteMedicine.objects.filter(
            doctor=doctor,
            medicine__is_active=True,
            medicine__is_registered=True,
        ).select_related('medicine')
        return Response(
            DoctorFavoriteMedicineSerializer(favorites, many=True).data
        )

    def post(self, request):
        if request.demo_actor.get('role') != 'DOCTOR':
            raise PermissionDenied('Favorite medicines are doctor-only')
        doctor = _verified_doctor(request)
        serializer = DoctorFavoriteMedicineSerializer(
            data=request.data,
            context={'doctor': doctor},
        )
        serializer.is_valid(raise_exception=True)
        favorite = serializer.save()
        return Response(
            DoctorFavoriteMedicineSerializer(favorite).data,
            status=status.HTTP_201_CREATED,
        )


class PrescriptionPdfView(APIView):
    def get(self, request, rx_id):
        rx = get_object_or_404(
            DigitalPrescription.objects.select_related('patient', 'doctor'),
            pk=rx_id,
        )
        actor = request.demo_actor

        if actor.get('role') == 'PATIENT':
            active_patient = _current_patient(request)
            if active_patient.id != rx.patient_id:
                raise PermissionDenied('Prescription PDF access denied')
        elif actor.get('role') == 'DOCTOR':
            doctor = _verified_doctor(request)
            if not doctor_can_access_patient(rx.patient_id, doctor):
                raise PermissionDenied('Prescription PDF access denied')
        else:
            raise PermissionDenied('Prescription PDF access denied')

        _audit(
            request,
            'PRESCRIPTION_PDF_DOWNLOADED',
            'DigitalPrescription',
            {'prescription_id': str(rx.id), 'rx_code': rx.rx_code},
        )
        response = HttpResponse(
            generate_rx_pdf_bytes(rx),
            content_type='application/pdf',
        )
        response['Content-Disposition'] = (
            f'attachment; filename="{rx.rx_code}.pdf"'
        )
        return response


class PrescriptionVerifyView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'rx_verify'

    def get(self, request, rx_code):
        rx = (
            DigitalPrescription.objects.filter(rx_code=rx_code)
            .select_related('doctor')
            .first()
        )
        if rx is None:
            return Response(
                {
                    'valid': False,
                    'status': 'TAMPERED',
                    'doctor_name': None,
                    'issued_at': None,
                }
            )

        is_valid = verify_rx_integrity(rx)
        return Response(
            {
                'valid': is_valid,
                'status': 'VERIFIED' if is_valid else 'TAMPERED',
                'doctor_name': rx.doctor.full_name,
                'issued_at': rx.issued_at.isoformat(),
            }
        )


class PublicRxVerifyView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'rx_verify'

    def get(self, request, rx_code):
        rx = (
            DigitalPrescription.objects.filter(rx_code__iexact=rx_code)
            .select_related('doctor')
            .first()
        )
        if rx is None:
            return Response(
                {
                    'valid': False,
                    'status': 'NOT_FOUND',
                    'rx_code': rx_code,
                    'doctor_name': None,
                    'council_reg_no': None,
                    'clinic_name': None,
                    'issued_at': None,
                    'void_reason': None,
                    'voided_at': None,
                }
            )

        workspace = ClinicWorkspace.objects.filter(doctor=rx.doctor).first()
        integrity_valid = verify_rx_integrity(rx)
        if not integrity_valid:
            status_value = 'TAMPERED'
            valid = False
        elif rx.status == DigitalPrescription.Status.VOIDED:
            status_value = 'VOIDED'
            valid = False
        else:
            status_value = 'VALID'
            valid = True

        return Response(
            {
                'valid': valid,
                'status': status_value,
                'rx_code': rx.rx_code,
                'doctor_name': rx.doctor.full_name,
                'council_reg_no': rx.doctor.council_reg_no,
                'clinic_name': workspace.clinic_name if workspace else None,
                'issued_at': rx.issued_at.isoformat(),
                'void_reason': rx.void_reason or None,
                'voided_at': rx.voided_at.isoformat() if rx.voided_at else None,
            }
        )


class EmergencyUnlockView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'emergency_gate'

    @transaction.atomic
    def post(self, request, token):
        serializer = EmergencyUnlockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            session = unlock_emergency_profile(
                token,
                data['responder_name'],
                data['emergency_reason'],
            )
        except MissingEmergencyPatient:
            return Response(
                {'detail': 'Unknown emergency token'},
                status=status.HTTP_404_NOT_FOUND,
            )
        except EmergencyAccessError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            emergency_session_payload(session),
            status=status.HTTP_201_CREATED,
        )


class EmergencySessionView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, session_id):
        session = (
            EmergencyAccessSession.objects.filter(pk=session_id)
            .select_related('patient')
            .first()
        )
        if session is None:
            return Response(
                {'detail': 'Emergency session not found'},
                status=status.HTTP_404_NOT_FOUND,
            )
        if emergency_session_is_expired(session):
            return Response(
                {'detail': 'Emergency access session has expired'},
                status=status.HTTP_410_GONE,
            )
        return Response(emergency_session_payload(session))
