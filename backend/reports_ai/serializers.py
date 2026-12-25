from pathlib import Path

from rest_framework import serializers

from .models import AdvisedLabTest, MedicalReport
from .services import MAX_REGENERATIONS


class MedicalReportSerializer(serializers.ModelSerializer):
    report_type_display = serializers.CharField(
        source='get_report_type_display',
        read_only=True,
    )
    patient_id = serializers.UUIDField(source='patient.id', read_only=True)
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    reviewed_by = serializers.UUIDField(source='reviewed_by_id', read_only=True)
    reviewed_by_name = serializers.CharField(
        source='reviewed_by.full_name',
        read_only=True,
        default=None,
    )
    verified_by_doctor = serializers.UUIDField(
        source='verified_by_doctor_id',
        read_only=True,
        allow_null=True,
        default=None,
    )
    verified_by_doctor_name = serializers.CharField(
        source='verified_by_doctor.full_name',
        read_only=True,
        default=None,
    )
    file_url = serializers.SerializerMethodField()
    file_name = serializers.SerializerMethodField()
    regenerations_remaining = serializers.SerializerMethodField()

    class Meta:
        model = MedicalReport
        fields = [
            'id',
            'patient_id',
            'patient_name',
            'title',
            'report_type',
            'report_type_display',
            'mime_type',
            'file_size_bytes',
            'external_lab_link',
            'ai_summary',
            'ai_flags',
            'ai_summary_translations',
            'regeneration_count',
            'regenerations_remaining',
            'is_doctor_reviewed',
            'reviewed_by',
            'reviewed_by_name',
            'doctor_clinical_note',
            'reviewed_at',
            'verified_by_doctor',
            'verified_by_doctor_name',
            'verified_at',
            'doctor_verification_note',
            'created_at',
            'file_name',
            'file_url',
        ]
        read_only_fields = fields

    def get_file_url(self, obj):
        return f'/api/reports/{obj.id}/file/'

    def get_file_name(self, obj):
        return Path(obj.file.name).name if obj.file else ''

    def get_regenerations_remaining(self, obj):
        return max(0, MAX_REGENERATIONS - obj.regeneration_count)


class ReportUploadSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=200)
    report_type = serializers.ChoiceField(choices=MedicalReport.ReportType.choices)
    file = serializers.FileField()
    external_lab_link = serializers.URLField(required=False, allow_blank=True)
    advised_test_id = serializers.UUIDField(required=False)


class DoctorReviewSerializer(serializers.Serializer):
    ai_summary = serializers.CharField(required=False, allow_blank=True)
    doctor_clinical_note = serializers.CharField(
        required=False,
        allow_blank=True,
    )


class ReportVerifySerializer(serializers.Serializer):
    ai_summary = serializers.CharField(required=False, allow_blank=True)
    doctor_verification_note = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=5000,
    )


class AdvisedLabTestSerializer(serializers.ModelSerializer):
    patient_id = serializers.UUIDField(source='patient.id', read_only=True)
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    doctor_id = serializers.UUIDField(source='doctor.id', read_only=True)
    doctor_name = serializers.CharField(source='doctor.full_name', read_only=True)
    linked_report_id = serializers.UUIDField(
        source='linked_report.id',
        read_only=True,
        allow_null=True,
        default=None,
    )
    status_display = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = AdvisedLabTest
        fields = [
            'id',
            'patient_id',
            'patient_name',
            'doctor_id',
            'doctor_name',
            'test_name',
            'status',
            'status_display',
            'linked_report_id',
            'created_at',
        ]
        read_only_fields = fields


class AdvisedLabTestCreateSerializer(serializers.Serializer):
    patient_id = serializers.UUIDField()
    test_name = serializers.CharField(max_length=200)
