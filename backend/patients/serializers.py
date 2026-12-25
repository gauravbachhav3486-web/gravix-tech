from rest_framework import serializers

from .models import ConsentGrant, PatientProfile


class PatientProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = PatientProfile
        fields = [
            'id',
            'full_name',
            'email',
            'phone',
            'blood_group',
            'critical_allergies',
            'emergency_contact_name',
            'emergency_contact_phone',
            'is_active',
            'created_at',
            'guardian',
            'relationship_label',
            'age',
            'gender',
            'blood_group',
            'critical_allergies',
            'emergency_contact_name',
            'emergency_contact_phone',
            'emergency_token',
        ]
        read_only_fields = fields


class EmergencyProfileUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = PatientProfile
        fields = [
            'blood_group',
            'critical_allergies',
            'emergency_contact_name',
            'emergency_contact_phone',
        ]


class ConsentGrantSerializer(serializers.ModelSerializer):
    doctor_id = serializers.UUIDField(source='doctor.id', read_only=True)
    doctor_name = serializers.CharField(source='doctor.full_name', read_only=True)
    medical_system = serializers.CharField(source='doctor.medical_system', read_only=True)
    specialty = serializers.CharField(source='doctor.specialty', read_only=True)

    class Meta:
        model = ConsentGrant
        fields = [
            'id',
            'doctor_id',
            'doctor_name',
            'medical_system',
            'specialty',
            'is_active',
            'granted_at',
            'revoked_at',
        ]
        read_only_fields = fields


class ConsentGrantCreateSerializer(serializers.Serializer):
    doctor_id = serializers.UUIDField()
