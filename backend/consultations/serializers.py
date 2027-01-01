import re

from django.core.exceptions import ObjectDoesNotExist
from django.utils import timezone
from rest_framework import serializers

from GravixHealth.security import sanitize_text

from .models import (
    ConsultationSlot,
    DigitalPrescription,
    DoctorFavoriteMedicine,
    EmergencyAccessSession,
    MedicineCatalog,
)
from .services import verify_rx_integrity


UPI_ID_PATTERN = r'^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$'


def normalize_medicine_row(row):
    """Normalize a medicine row, dropping rows with a blank name."""
    if isinstance(row, str):
        name = row.strip()
        if not name:
            return None
        return {
            'medicine': name,
            'dosage': '',
            'duration': '',
            'timing': '',
            'instructions': '',
            'generic_salt': '',
        }
    if not isinstance(row, dict):
        return None
    name = str(row.get('name') or row.get('medicine') or '').strip()
    if not name:
        return None
    return {
        'medicine': name,
        'dosage': str(row.get('dosage') or ''),
        'duration': str(row.get('duration') or row.get('days') or ''),
        'timing': str(row.get('timing') or ''),
        'instructions': str(row.get('instructions') or ''),
        'generic_salt': str(row.get('generic_salt') or ''),
    }



class ConsultationSlotSerializer(serializers.ModelSerializer):
    patient_id = serializers.UUIDField(read_only=True)
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    patient_age = serializers.IntegerField(source='patient.age', read_only=True)
    doctor_id = serializers.UUIDField(read_only=True)
    doctor_name = serializers.CharField(source='doctor.full_name', read_only=True)
    doctor_specialty = serializers.CharField(source='doctor.specialty', read_only=True)
    doctor_medical_system = serializers.CharField(
        source='doctor.medical_system',
        read_only=True,
    )
    booking_mode_label = serializers.CharField(
        source='get_booking_mode_display',
        read_only=True,
    )
    consultation_mode_label = serializers.CharField(
        source='get_consultation_mode_display',
        read_only=True,
    )
    queue_status_label = serializers.CharField(
        source='get_queue_status_display',
        read_only=True,
    )
    payment_status_label = serializers.CharField(
        source='get_payment_status_display',
        read_only=True,
    )
    payment_mode_label = serializers.CharField(
        source='get_payment_mode_display',
        read_only=True,
    )
    clinic_name = serializers.SerializerMethodField()
    clinic_upi_id = serializers.SerializerMethodField()
    refund_status_label = serializers.CharField(
        source='get_refund_status_display',
        read_only=True,
    )
    refund_elapsed_hours = serializers.SerializerMethodField()
    refund_eligible = serializers.SerializerMethodField()

    class Meta:
        model = ConsultationSlot
        fields = [
            'id',
            'token_number',
            'patient_id',
            'patient_name',
            'patient_age',
            'doctor_id',
            'doctor_name',
            'doctor_specialty',
            'doctor_medical_system',
            'booking_mode',
            'booking_mode_label',
            'consultation_mode',
            'consultation_mode_label',
            'slot_time',
            'duration_mins',
            'queue_status',
            'queue_status_label',
            'has_uploaded_report',
            'payment_status',
            'payment_status_label',
            'payment_mode',
            'payment_mode_label',
            'fee_amount',
            'utr_number',
            'payment_confirmed_at',
            'payment_confirmed_by',
            'collected_by',
            'paid_at',
            'refund_status',
            'refund_status_label',
            'refund_reason',
            'patient_refund_upi',
            'refund_utr',
            'refund_requested_at',
            'refund_settled_at',
            'refund_elapsed_hours',
            'refund_eligible',
            'amount_inr',
            'clinic_name',
            'clinic_upi_id',
            'created_at',
        ]
        read_only_fields = fields

    def _clinic(self, obj):
        try:
            return obj.doctor.clinic
        except ObjectDoesNotExist:
            return None

    def get_clinic_name(self, obj):
        clinic = self._clinic(obj)
        return clinic.clinic_name if clinic else None

    def get_clinic_upi_id(self, obj):
        clinic = self._clinic(obj)
        return clinic.clinic_upi_id if clinic else ''

    def get_refund_elapsed_hours(self, obj):
        if obj.refund_requested_at is None:
            return None
        elapsed = timezone.now() - obj.refund_requested_at
        return max(0, int(elapsed.total_seconds() // 3600))

    def get_refund_eligible(self, obj):
        return (
            obj.payment_status
            in {
                ConsultationSlot.PaymentStatus.PAID,
                ConsultationSlot.PaymentStatus.UPI_VERIFICATION_PENDING,
            }
            and obj.queue_status != ConsultationSlot.QueueStatus.COMPLETED
            and obj.refund_status
            in {
                ConsultationSlot.RefundStatus.NONE,
                ConsultationSlot.RefundStatus.REJECTED,
            }
        )


class ConsultationBookSerializer(serializers.Serializer):
    doctor_id = serializers.UUIDField()
    booking_mode = serializers.ChoiceField(
        choices=ConsultationSlot.BookingMode.choices,
        default=ConsultationSlot.BookingMode.SCHEDULED_AUDIO,
    )
    consultation_mode = serializers.ChoiceField(
        choices=ConsultationSlot.ConsultationMode.choices,
        default=ConsultationSlot.ConsultationMode.IN_CLINIC,
    )
    slot_time = serializers.DateTimeField(required=False)
    duration_mins = serializers.ChoiceField(
        choices=[15, 30, 45, 60],
        default=15,
    )
    amount_inr = serializers.DecimalField(
        max_digits=8,
        decimal_places=2,
        required=False,
        min_value=0,
    )
    payment_mode = serializers.ChoiceField(
        choices=ConsultationSlot.PaymentMode.choices,
        default=ConsultationSlot.PaymentMode.CASH,
    )


class ConsultationUpiSubmitSerializer(serializers.Serializer):
    utr_number = serializers.RegexField(
        regex=r'^\d{12}$',
        error_messages={
            'invalid': 'Enter the 12-digit UTR number from your UPI app.',
        },
    )


class ConsultationConfirmPaymentSerializer(serializers.Serializer):
    payment_mode = serializers.ChoiceField(
        choices=ConsultationSlot.PaymentMode.choices,
        required=False,
    )
    utr_number = serializers.RegexField(
        regex=r'^\d{12}$',
        required=False,
        allow_blank=True,
    )


class ConsultationRefundRequestSerializer(serializers.Serializer):
    refund_reason = serializers.CharField(
        max_length=120,
        required=False,
        allow_blank=True,
    )
    reason = serializers.CharField(
        max_length=120,
        required=False,
        allow_blank=True,
        write_only=True,
    )
    patient_refund_upi = serializers.CharField(
        max_length=120,
        required=False,
        allow_blank=True,
    )
    refund_upi = serializers.CharField(
        max_length=120,
        required=False,
        allow_blank=True,
        write_only=True,
    )

    def validate(self, attrs):
        upi_id = (
            attrs.get('patient_refund_upi')
            or attrs.get('refund_upi')
            or ''
        ).strip()
        if not upi_id:
            raise serializers.ValidationError(
                {'patient_refund_upi': 'Enter the UPI ID that should receive the refund.'}
            )
        if not re.fullmatch(UPI_ID_PATTERN, upi_id):
            raise serializers.ValidationError(
                {'patient_refund_upi': 'Enter a valid UPI ID, for example name@bank.'}
            )

        reason = sanitize_text(
            attrs.get('refund_reason') or attrs.get('reason') or ''
        )
        if len(reason) > 120:
            raise serializers.ValidationError(
                {'refund_reason': 'Keep the refund reason within 120 characters.'}
            )
        return {
            'refund_reason': reason,
            'patient_refund_upi': upi_id.lower(),
        }


class ConsultationRefundSettleSerializer(serializers.Serializer):
    refund_utr = serializers.RegexField(
        regex=r'^\d{12}$',
        error_messages={
            'invalid': 'Enter the 12-digit UTR from the refund transaction.',
        },
    )


class RefundResolveSerializer(serializers.Serializer):
    action = serializers.CharField(required=False, allow_blank=True)
    refund_status = serializers.CharField(required=False, allow_blank=True)
    status = serializers.CharField(required=False, allow_blank=True)
    refund_utr = serializers.RegexField(
        regex=r'^\d{12}$',
        required=False,
        allow_blank=True,
    )
    admin_note = serializers.CharField(
        max_length=500,
        required=False,
        allow_blank=True,
    )
    resolution_note = serializers.CharField(
        max_length=500,
        required=False,
        allow_blank=True,
        write_only=True,
    )

    def validate(self, attrs):
        raw_status = (
            attrs.get('action')
            or attrs.get('refund_status')
            or attrs.get('status')
            or ''
        ).strip().upper()
        status_aliases = {
            'APPROVE': ConsultationSlot.RefundStatus.REFUNDED,
            'APPROVED': ConsultationSlot.RefundStatus.REFUNDED,
            'REFUND': ConsultationSlot.RefundStatus.REFUNDED,
            'REFUNDED': ConsultationSlot.RefundStatus.REFUNDED,
            'REJECT': ConsultationSlot.RefundStatus.REJECTED,
            'REJECTED': ConsultationSlot.RefundStatus.REJECTED,
        }
        resolved_status = status_aliases.get(raw_status)
        if resolved_status is None:
            raise serializers.ValidationError(
                {'action': 'Choose REFUNDED or REJECTED.'}
            )

        refund_utr = (attrs.get('refund_utr') or '').strip()
        if resolved_status == ConsultationSlot.RefundStatus.REFUNDED and not refund_utr:
            raise serializers.ValidationError(
                {'refund_utr': 'A 12-digit refund UTR is required to mark a refund sent.'}
            )
        note = sanitize_text(
            attrs.get('admin_note') or attrs.get('resolution_note') or ''
        )
        return {
            'status': resolved_status,
            'refund_utr': refund_utr or None,
            'admin_note': note,
        }


class ConsultationStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=ConsultationSlot.QueueStatus.choices)


class PrescriptionIssueSerializer(serializers.Serializer):
    patient_id = serializers.UUIDField()
    consultation_id = serializers.UUIDField(required=False, allow_null=True)
    medical_system = serializers.ChoiceField(
        choices=DigitalPrescription.MedicalSystem.choices,
    )
    symptoms = serializers.ListField(
        child=serializers.CharField(allow_blank=True),
        required=False,
        default=list,
    )
    medicines = serializers.ListField(
        child=serializers.JSONField(),
        required=False,
        default=list,
    )
    advised_tests = serializers.ListField(
        child=serializers.JSONField(),
        required=False,
        default=list,
    )
    clinical_notes = serializers.CharField(
        required=False,
        allow_blank=True,
        default='',
    )
    patient_weight_kg = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=0,
        max_value=250,
    )

    def validate(self, attrs):
        symptoms = [
            str(item).strip()
            for item in attrs.get('symptoms', [])
            if str(item).strip()
        ]
        medicines = [
            normalized
            for normalized in (normalize_medicine_row(item) for item in attrs.get('medicines', []))
            if normalized is not None
        ]
        if not symptoms and not medicines:
            raise serializers.ValidationError(
                'At least one symptom or medicine is required'
            )
        attrs['symptoms'] = symptoms
        attrs['medicines'] = medicines
        return attrs


class DigitalPrescriptionSerializer(serializers.ModelSerializer):
    patient_id = serializers.UUIDField(read_only=True)
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    doctor_id = serializers.UUIDField(read_only=True)
    doctor_name = serializers.CharField(source='doctor.full_name', read_only=True)
    consultation_id = serializers.UUIDField(read_only=True, allow_null=True)
    medical_system_label = serializers.CharField(
        source='get_medical_system_display',
        read_only=True,
    )
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    superseded_by = serializers.UUIDField(read_only=True, allow_null=True)
    is_signature_valid = serializers.SerializerMethodField()

    class Meta:
        model = DigitalPrescription
        fields = [
            'id',
            'rx_code',
            'consultation_id',
            'patient_id',
            'patient_name',
            'doctor_id',
            'doctor_name',
            'medical_system',
            'medical_system_label',
            'symptoms',
            'medicines',
            'advised_tests',
            'clinical_notes',
            'patient_weight_kg',
            'status',
            'status_label',
            'void_reason',
            'voided_at',
            'superseded_by',
            'hmac_signature',
            'is_locked',
            'issued_at',
            'is_signature_valid',
        ]
        read_only_fields = fields

    def get_is_signature_valid(self, obj):
        return verify_rx_integrity(obj)


class MedicineCatalogSerializer(serializers.ModelSerializer):
    dosage_form_label = serializers.CharField(
        source='get_dosage_form_display',
        read_only=True,
    )
    medical_system_label = serializers.CharField(
        source='get_medical_system_display',
        read_only=True,
    )
    strength = serializers.CharField(source='default_strength', read_only=True)
    system = serializers.CharField(source='medical_system', read_only=True)

    class Meta:
        model = MedicineCatalog
        fields = [
            'id',
            'brand_name',
            'generic_salt',
            'dosage_form',
            'dosage_form_label',
            'default_strength',
            'strength',
            'default_dosage',
            'default_duration',
            'default_instructions',
            'medical_system',
            'system',
            'medical_system_label',
            'regulatory_authority',
            'registration_code',
            'is_registered',
            'is_schedule_x',
            'is_pediatric_friendly',
        ]
        read_only_fields = fields


class MedicineSearchResultSerializer(MedicineCatalogSerializer):
    online_blocked = serializers.SerializerMethodField()
    warning = serializers.SerializerMethodField()

    class Meta(MedicineCatalogSerializer.Meta):
        fields = [
            *MedicineCatalogSerializer.Meta.fields,
            'online_blocked',
            'warning',
        ]
        read_only_fields = fields

    def get_online_blocked(self, obj):
        return bool(
            self.context.get('mode') == 'ONLINE' and obj.is_schedule_x
        )

    def get_warning(self, obj):
        if self.context.get('mode') == 'ONLINE' and obj.is_schedule_x:
            return 'In-clinic visit required for Schedule-X drugs'
        return ''


class DoctorFavoriteMedicineSerializer(serializers.ModelSerializer):
    medicine_id = serializers.UUIDField(write_only=True)
    medicine = MedicineCatalogSerializer(read_only=True)

    class Meta:
        model = DoctorFavoriteMedicine
        fields = [
            'id',
            'medicine_id',
            'medicine',
            'default_frequency',
            'default_timing',
            'default_duration',
            'created_at',
        ]
        read_only_fields = ['id', 'medicine', 'created_at']

    def validate_medicine_id(self, value):
        medicine = MedicineCatalog.objects.filter(
            pk=value,
            is_active=True,
            is_registered=True,
        ).first()
        if medicine is None:
            raise serializers.ValidationError('Medicine not found in the registered catalog')
        return medicine

    def create(self, validated_data):
        doctor = self.context['doctor']
        medicine = validated_data.pop('medicine_id')
        favorite, _ = DoctorFavoriteMedicine.objects.update_or_create(
            doctor=doctor,
            medicine=medicine,
            defaults=validated_data,
        )
        return favorite


class PrescriptionVoidSerializer(serializers.Serializer):
    void_reason = serializers.CharField(max_length=500)
    revised_prescription = PrescriptionIssueSerializer(required=False)

    def validate_void_reason(self, value):
        reason = value.strip()
        if len(reason) < 3:
            raise serializers.ValidationError('Enter a clear reason for voiding this prescription')
        return reason


class EmergencyUnlockSerializer(serializers.Serializer):
    responder_name = serializers.CharField(max_length=150)
    emergency_reason = serializers.ChoiceField(
        choices=EmergencyAccessSession.EmergencyReason.choices,
    )
