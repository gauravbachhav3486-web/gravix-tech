from rest_framework import serializers

from doctors.services import VERIFICATION_STATUSES

from .models import AuditLog, GrievanceTicket


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = [
            'id',
            'timestamp',
            'actor_hashed_id',
            'actor_role',
            'action_type',
            'target_resource_type',
            'metadata_json',
        ]
        read_only_fields = fields


class GrievanceTicketSerializer(serializers.ModelSerializer):
    patient_id = serializers.UUIDField(source='patient.id', read_only=True)
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    doctor_id = serializers.UUIDField(source='doctor.id', read_only=True)
    doctor_name = serializers.CharField(source='doctor.full_name', read_only=True)
    direction_display = serializers.CharField(source='get_direction_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = GrievanceTicket
        fields = [
            'id',
            'ticket_code',
            'direction',
            'direction_display',
            'patient_id',
            'patient_name',
            'doctor_id',
            'doctor_name',
            'category',
            'description',
            'status',
            'status_display',
            'admin_note',
            'created_at',
        ]
        read_only_fields = fields


class GrievanceCreateSerializer(serializers.Serializer):
    direction = serializers.ChoiceField(
        choices=GrievanceTicket.Direction.choices,
        required=False,
    )
    patient_id = serializers.UUIDField(required=False)
    doctor_id = serializers.UUIDField(required=False)
    category = serializers.CharField(max_length=100)
    description = serializers.CharField()


class GrievanceResolveSerializer(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=[
            GrievanceTicket.Status.WARNING_ISSUED,
            GrievanceTicket.Status.ACCOUNT_RESTRICTED,
            GrievanceTicket.Status.RESOLVED,
        ],
    )
    admin_note = serializers.CharField(required=False, allow_blank=True)


class CredentialingReviewSerializer(serializers.Serializer):
    verification_status = serializers.ChoiceField(
        choices=VERIFICATION_STATUSES,
        required=False,
    )
    upgrade_action = serializers.ChoiceField(
        choices=('APPROVE', 'REJECT', 'approve', 'reject'),
        required=False,
    )

    def validate_upgrade_action(self, value):
        return (value or '').upper()

    def validate(self, attrs):
        if not attrs.get('verification_status') and not attrs.get('upgrade_action'):
            raise serializers.ValidationError(
                'verification_status or upgrade_action is required.'
            )
        return attrs
