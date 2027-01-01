from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from GravixHealth.permissions import IsAnyDemoActor, IsSuperAdminActor
from consultations.models import ConsultationSlot
from consultations.serializers import (
    ConsultationSlotSerializer,
    RefundResolveSerializer,
)
from consultations.services import escalate_stale_refunds
from doctors.models import COUNCIL_REG_DUPLICATE_MESSAGE
from doctors.serializers import AdminDoctorProfileSerializer
from doctors.services import get_doctor, list_credentialing_queue, review_doctor
from patients.services import get_patient_profile
from super_admin.services import record_audit_log

from .models import AuditLog, GrievanceTicket
from .serializers import (
    AuditLogSerializer,
    CredentialingReviewSerializer,
    GrievanceCreateSerializer,
    GrievanceResolveSerializer,
    GrievanceTicketSerializer,
)


def _audit(request, action_type, resource_type, metadata):
    actor = request.demo_actor
    return record_audit_log(
        actor.get('email') or actor.get('profile_id') or actor.get('role'),
        actor.get('role', 'SYSTEM'),
        action_type,
        resource_type,
        metadata,
    )


class CredentialingListView(APIView):
    permission_classes = [IsSuperAdminActor]

    def get(self, request):
        doctors = list_credentialing_queue()
        return Response(AdminDoctorProfileSerializer(doctors, many=True).data)


class CredentialingReviewView(APIView):
    permission_classes = [IsSuperAdminActor]

    @transaction.atomic
    def patch(self, request, doctor_id):
        serializer = CredentialingReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            doctor = review_doctor(
                doctor_id,
                verification_status=data.get('verification_status') or None,
                upgrade_action=data.get('upgrade_action') or None,
            )
        except ValidationError:
            return Response(
                {'detail': COUNCIL_REG_DUPLICATE_MESSAGE},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if doctor is None:
            return Response({'detail': 'Doctor not found'}, status=404)

        upgrade_action = data.get('upgrade_action')
        if upgrade_action == 'APPROVE':
            audit_action = 'DOCTOR_QUALIFICATION_UPGRADE_APPROVED'
        elif upgrade_action == 'REJECT':
            audit_action = 'DOCTOR_QUALIFICATION_UPGRADE_REJECTED'
        else:
            audit_action = 'DOCTOR_CREDENTIAL_REVIEWED'
        _audit(
            request,
            audit_action,
            'DoctorProfile',
            {
                'doctor_id': str(doctor.id),
                'verification_status': doctor.verification_status,
                'qualification': doctor.qualification,
                'council_reg_no': doctor.council_reg_no,
                'upgrade_action': upgrade_action,
            },
        )
        return Response(AdminDoctorProfileSerializer(doctor).data)


class GrievanceListCreateView(APIView):
    permission_classes = [IsAnyDemoActor]

    def get(self, request):
        actor = request.demo_actor
        tickets = GrievanceTicket.objects.select_related('patient', 'doctor').all()

        if actor['role'] == 'PATIENT':
            tickets = tickets.filter(patient_id=actor['profile_id'])
        elif actor['role'] == 'DOCTOR':
            tickets = tickets.filter(doctor_id=actor['profile_id'])

        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(tickets, request)
        if page is not None:
            return paginator.get_paginated_response(
                GrievanceTicketSerializer(page, many=True).data
            )
        return Response(GrievanceTicketSerializer(tickets, many=True).data)

    def post(self, request):
        serializer = GrievanceCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        actor = request.demo_actor

        if actor['role'] == 'PATIENT':
            doctor_id = data.get('doctor_id')
            if not doctor_id:
                return Response(
                    {'detail': 'doctor_id is required for patient tickets'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            doctor = get_doctor(doctor_id)
            patient = get_patient_profile(actor['profile_id'])
            direction = GrievanceTicket.Direction.PATIENT_TO_DOCTOR
        elif actor['role'] == 'DOCTOR':
            patient_id = data.get('patient_id')
            if not patient_id:
                return Response(
                    {'detail': 'patient_id is required for doctor tickets'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            patient = get_patient_profile(patient_id)
            doctor = get_doctor(actor['profile_id'])
            direction = GrievanceTicket.Direction.DOCTOR_TO_PATIENT
        else:
            direction = data.get('direction')
            patient = get_patient_profile(data.get('patient_id'))
            doctor = get_doctor(data.get('doctor_id'))
            if direction not in GrievanceTicket.Direction.values:
                return Response(
                    {'detail': 'direction, patient_id and doctor_id are required'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if patient is None or doctor is None:
            raise PermissionDenied('Demo patient or doctor profile not found')

        ticket = GrievanceTicket.objects.create(
            direction=direction,
            patient=patient,
            doctor=doctor,
            category=data['category'],
            description=data['description'],
        )
        _audit(
            request,
            'GRIEVANCE_CREATED',
            'GrievanceTicket',
            {
                'ticket_code': ticket.ticket_code,
                'direction': ticket.direction,
            },
        )
        return Response(
            GrievanceTicketSerializer(ticket).data,
            status=status.HTTP_201_CREATED,
        )


class GrievanceResolveView(APIView):
    permission_classes = [IsSuperAdminActor]

    @transaction.atomic
    def patch(self, request, ticket_id):
        ticket = get_object_or_404(GrievanceTicket, pk=ticket_id)
        serializer = GrievanceResolveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        ticket.status = serializer.validated_data['status']
        if 'admin_note' in serializer.validated_data:
            ticket.admin_note = serializer.validated_data['admin_note']
        ticket.save(update_fields=['status', 'admin_note'])

        _audit(
            request,
            'GRIEVANCE_RESOLVED',
            'GrievanceTicket',
            {
                'ticket_code': ticket.ticket_code,
                'status': ticket.status,
            },
        )
        return Response(GrievanceTicketSerializer(ticket).data)


class RefundEscalationListView(APIView):
    permission_classes = [IsSuperAdminActor]

    def get(self, request):
        escalate_stale_refunds(
            ConsultationSlot.objects.filter(
                refund_status=ConsultationSlot.RefundStatus.REQUESTED,
            )
        )
        slots = ConsultationSlot.objects.filter(
            refund_status=ConsultationSlot.RefundStatus.ESCALATED,
        ).select_related('patient', 'doctor')
        slots = slots.order_by('refund_requested_at')
        return Response(ConsultationSlotSerializer(slots, many=True).data)


class RefundEscalationResolveView(APIView):
    permission_classes = [IsSuperAdminActor]

    @transaction.atomic
    def post(self, request, consultation_id):
        return self._resolve(request, consultation_id)

    @transaction.atomic
    def patch(self, request, consultation_id):
        return self._resolve(request, consultation_id)

    def _resolve(self, request, consultation_id):
        slot = get_object_or_404(ConsultationSlot, pk=consultation_id)
        if slot.refund_status not in {
            ConsultationSlot.RefundStatus.REQUESTED,
            ConsultationSlot.RefundStatus.ESCALATED,
        }:
            return Response(
                {'detail': 'This refund is not awaiting admin resolution.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = RefundResolveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        refund_utr = data['refund_utr']

        if data['status'] == ConsultationSlot.RefundStatus.REFUNDED:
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
        else:
            slot.refund_status = ConsultationSlot.RefundStatus.REJECTED
            slot.refund_utr = None
            slot.refund_settled_at = None
        slot.save(
            update_fields=[
                'refund_status',
                'refund_utr',
                'refund_settled_at',
            ]
        )

        _audit(
            request,
            'REFUND_RESOLVED',
            'ConsultationSlot',
            {
                'slot_id': str(slot.id),
                'doctor_id': str(slot.doctor_id),
                'refund_status': slot.refund_status,
                'admin_note': data['admin_note'],
            },
        )
        return Response(ConsultationSlotSerializer(slot).data)


class AuditLogListView(APIView):
    permission_classes = [IsSuperAdminActor]

    def get(self, request):
        logs = AuditLog.objects.all()[:500]
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(logs, request)
        if page is not None:
            return paginator.get_paginated_response(
                AuditLogSerializer(page, many=True).data
            )
        return Response(AuditLogSerializer(logs, many=True).data)

