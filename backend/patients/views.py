from django.db import transaction
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from GravixHealth.permissions import IsPatientActor
from GravixHealth.security import sanitize_text
from doctors.services import get_doctor
from patients.services import resolve_active_patient, resolve_patient_for_actor
from super_admin.services import record_audit_log

from . import services
from .models import ConsentGrant, PatientProfile
from .serializers import (
    ConsentGrantCreateSerializer,
    ConsentGrantSerializer,
    EmergencyProfileUpdateSerializer,
    PatientProfileSerializer,
)


def _current_patient(request, patient_id=None) -> PatientProfile:
    """Resolve the acting patient, allowing family dependents via patient_id."""
    if patient_id:
        actor = getattr(request, 'demo_actor', None) or {}
        actor_profile_id = actor.get('profile_id')
        patient = resolve_patient_for_actor(patient_id, actor_profile_id)
        if patient is None:
            raise Http404('Patient profile not found')
        return patient

    patient = resolve_active_patient(request)
    if patient is None:
        raise PermissionDenied('A patient profile is required')
    return patient


def _audit(request, action_type, resource_type, metadata):
    actor = request.demo_actor
    return record_audit_log(
        actor.get('email') or actor.get('profile_id') or actor.get('role'),
        actor.get('role', 'SYSTEM'),
        action_type,
        resource_type,
        metadata,
    )


class PatientMeView(APIView):
    permission_classes = [IsPatientActor]

    def get(self, request):
        patient = _current_patient(request)
        return Response(PatientProfileSerializer(patient).data)


class PatientEmergencyUpdateView(APIView):
    permission_classes = [IsPatientActor]

    @transaction.atomic
    def patch(self, request):
        patient = _current_patient(request)
        serializer = EmergencyProfileUpdateSerializer(
            patient,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        _audit(
            request,
            'EMERGENCY_PROFILE_UPDATED',
            'PatientProfile',
            {
                'patient_id': str(patient.id),
                'fields': sorted(serializer.validated_data.keys()),
            },
        )
        return Response(PatientProfileSerializer(patient).data)


class PatientConsentListView(APIView):
    permission_classes = [IsPatientActor]

    def get(self, request):
        patient = _current_patient(request)
        grants = ConsentGrant.objects.filter(patient=patient).select_related('doctor')
        return Response(ConsentGrantSerializer(grants, many=True).data)


class PatientConsentGrantView(APIView):
    permission_classes = [IsPatientActor]

    def post(self, request):
        patient = _current_patient(request)
        serializer = ConsentGrantCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        doctor = get_doctor(serializer.validated_data['doctor_id'])
        if doctor is None:
            return Response(
                {'detail': 'Doctor not found'},
                status=status.HTTP_404_NOT_FOUND,
            )

        consent, created = services.grant_doctor_consent(patient, doctor)
        _audit(
            request,
            'CONSENT_GRANTED',
            'ConsentGrant',
            {
                'patient_id': str(patient.id),
                'doctor_id': str(doctor.id),
            },
        )
        response_status = status.HTTP_201_CREATED if created else status.HTTP_200_OK
        return Response(ConsentGrantSerializer(consent).data, status=response_status)


class PatientConsentRevokeView(APIView):
    permission_classes = [IsPatientActor]

    def post(self, request, doctor_id):
        patient = _current_patient(request)
        doctor = get_doctor(doctor_id)
        if doctor is None:
            return Response(
                {'detail': 'Doctor not found'},
                status=status.HTTP_404_NOT_FOUND,
            )

        updated = services.revoke_doctor_consent(patient, doctor)
        if not updated:
            return Response(
                {'detail': 'No active consent found for this doctor'},
                status=status.HTTP_404_NOT_FOUND,
            )

        _audit(
            request,
            'CONSENT_REVOKED',
            'ConsentGrant',
            {
                'patient_id': str(patient.id),
                'doctor_id': str(doctor.id),
            },
        )
        return Response(
            {
                'detail': 'Consent revoked',
                'doctor_id': str(doctor_id),
                'revoked_grants': updated,
            }
        )


class PatientFamilyListView(APIView):
    """List dependents belonging to the acting patient (guardian scope)."""

    permission_classes = [IsPatientActor]

    def get(self, request):
        patient = _current_patient(request)
        dependents = (
            PatientProfile.objects
            .filter(guardian=patient, is_active=True)
            .exclude(pk=patient.pk)
            .order_by('created_at')
        )
        members = [patient, *dependents]
        return Response(
            {
                'primary': PatientProfileSerializer(patient).data,
                'dependents': PatientProfileSerializer(dependents, many=True).data,
                'members': PatientProfileSerializer(members, many=True).data,
            }
        )


class PatientFamilyAddView(APIView):
    """Add a dependent family member under the acting patient (guardian)."""

    permission_classes = [IsPatientActor]

    def post(self, request):
        patient = _current_patient(request)
        data = request.data or {}
        full_name = (data.get('full_name') or '').strip()
        if not full_name:
            return Response(
                {'detail': 'full_name is required for a family member.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        relationship_label = (
            (data.get('relationship_label') or 'CHILD').strip().upper()
        )
        if relationship_label not in PatientProfile.RelationshipLabel.values:
            return Response(
                {'detail': 'Invalid relationship_label.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if patient.guardian_id is not None:
            return Response(
                {
                    'detail': (
                        'Family members cannot add dependents while acting '
                        'as a dependent.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        active_dependents = PatientProfile.objects.filter(
            guardian=patient,
            is_active=True,
        )
        if active_dependents.count() >= 5:
            return Response(
                {
                    'detail': (
                        'Family member limit reached. A primary account may '
                        'link up to 5 dependents.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        dependent = PatientProfile.objects.create(
            full_name=full_name,
            email=(
                f"{patient.id.hex[:8]}.{abs(hash(full_name)) % 100000000}@"
                f"{patient.email.split('@')[1]}"
            ).lower(),
            phone=data.get('phone', '') or '',
            age=data.get('age') or None,
            gender=(data.get('gender') or '').strip()[:10],
            blood_group=data.get('blood_group') or 'O+',
            critical_allergies=sanitize_text(data.get('critical_allergies') or 'None') or 'None',
            emergency_contact_name=data.get('emergency_contact_name') or patient.full_name,
            emergency_contact_phone=data.get('emergency_contact_phone') or patient.phone,
            guardian=patient,
            relationship_label=relationship_label,
        )

        record_audit_log(
            request.demo_actor.get('email') or patient.email,
            'PATIENT',
            'FAMILY_MEMBER_ADDED',
            'PatientProfile',
            {
                'patient_id': str(patient.id),
                'guardian_id': str(patient.id),
                'dependent_id': str(dependent.id),
                'relationship_label': relationship_label,
            },
        )

        return Response(
            PatientProfileSerializer(dependent).data,
            status=status.HTTP_201_CREATED,
        )


class PatientFamilyDeleteView(APIView):
    """Remove a dependent family member linked to the acting primary patient."""

    permission_classes = [IsPatientActor]

    def delete(self, request, member_id):
        acting_patient = _current_patient(request)
        actor = request.demo_actor or {}
        primary_id = str(actor.get('profile_id') or acting_patient.id)

        member = PatientProfile.objects.filter(pk=member_id).first()
        if member is None:
            return Response(
                {'detail': 'Family member not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        if str(member.pk) == primary_id or member.guardian_id is None:
            return Response(
                {'detail': 'Primary profile cannot be deleted.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if str(member.guardian_id) != primary_id:
            return Response(
                {'detail': 'You can only remove your own dependents.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        if (
            member.consultation_slots.exists()
            or member.digital_prescriptions.exists()
            or member.medical_reports.exists()
        ):
            return Response(
                {'detail': 'Family member with clinical records cannot be deleted.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        dependent_id = str(member.pk)
        member.delete()

        record_audit_log(
            actor.get('email') or acting_patient.email,
            'PATIENT',
            'FAMILY_MEMBER_DELETED',
            'PatientProfile',
            {
                'patient_id': primary_id,
                'guardian_id': primary_id,
                'dependent_id': dependent_id,
            },
        )

        return Response(
            {'detail': 'Family member deleted.', 'dependent_id': dependent_id},
            status=status.HTTP_200_OK,
        )
