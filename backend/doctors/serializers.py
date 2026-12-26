import mimetypes
import re

from django.core.exceptions import ObjectDoesNotExist
from django.core.files.base import ContentFile
from django.urls import reverse
from django.utils import timezone
from rest_framework import serializers

from consultations.models import ConsultationSlot, doctor_token_prefix
from reports_ai.services import UploadValidationError

from .models import (
    ClinicStaff,
    ClinicWorkspace,
    DoctorProfile,
    HospitalAssociateMembership,
    HospitalOrganization,
)
from .services import official_registry_links, validate_clinic_asset_upload
from .subscriptions import LAUNCH_PLANS


def _public_live_queue(doctor, hospital=None):
    today = timezone.localdate()
    day_slots = ConsultationSlot.objects.filter(
        doctor=doctor,
        slot_time__date=today,
    )
    slots = day_slots
    if hospital is None:
        slots = slots.filter(hospital__isnull=True)
    else:
        slots = slots.filter(hospital=hospital)
    waiting = slots.filter(
        queue_status=ConsultationSlot.QueueStatus.WAITING
    ).count()
    in_consult = slots.filter(
        queue_status=ConsultationSlot.QueueStatus.IN_CONSULT
    ).count()
    completed = slots.filter(
        queue_status=ConsultationSlot.QueueStatus.COMPLETED
    ).count()
    next_sequence = day_slots.count() + 1
    return {
        'date': today.isoformat(),
        'waiting_count': waiting,
        'in_consult_count': in_consult,
        'completed_count': completed,
        'next_token': next_sequence,
        'next_token_label': f'{doctor_token_prefix(doctor)}-{next_sequence:02d}',
        'estimated_wait_mins': waiting * 15,
    }


class DoctorProfileSerializer(serializers.ModelSerializer):
    medical_system_display = serializers.CharField(
        source='get_medical_system_display',
        read_only=True,
    )
    verification_status_display = serializers.CharField(
        source='get_verification_status_display',
        read_only=True,
    )
    subscription_tier_display = serializers.CharField(
        source='get_subscription_tier_display',
        read_only=True,
    )
    billing_cycle_display = serializers.CharField(
        source='get_billing_cycle_display',
        read_only=True,
    )
    subscription_status_display = serializers.CharField(
        source='get_subscription_status_display',
        read_only=True,
    )
    trial_days_remaining = serializers.IntegerField(read_only=True)
    subscription_active = serializers.BooleanField(read_only=True)

    class Meta:
        model = DoctorProfile
        fields = [
            'id',
            'full_name',
            'email',
            'medical_system',
            'medical_system_display',
            'specialty',
            'council_reg_no',
            'consultation_fee',
            'slot_durations',
            'verification_status',
            'verification_status_display',
            'is_active',
            'subscription_tier',
            'subscription_tier_display',
            'billing_cycle',
            'billing_cycle_display',
            'trial_ends_at',
            'trial_days_remaining',
            'subscription_expires_at',
            'subscription_status',
            'subscription_status_display',
            'subscription_active',
            'created_at',
        ]
        read_only_fields = fields


class DoctorSubscriptionSerializer(serializers.ModelSerializer):
    subscription_tier_display = serializers.CharField(
        source='get_subscription_tier_display',
        read_only=True,
    )
    billing_cycle_display = serializers.CharField(
        source='get_billing_cycle_display',
        read_only=True,
    )
    subscription_status_display = serializers.CharField(
        source='get_subscription_status_display',
        read_only=True,
    )
    trial_days_remaining = serializers.IntegerField(read_only=True)
    subscription_active = serializers.BooleanField(read_only=True)
    plans = serializers.SerializerMethodField()

    class Meta:
        model = DoctorProfile
        fields = [
            'subscription_tier',
            'subscription_tier_display',
            'billing_cycle',
            'billing_cycle_display',
            'trial_ends_at',
            'trial_days_remaining',
            'subscription_expires_at',
            'subscription_status',
            'subscription_status_display',
            'subscription_active',
            'plans',
        ]
        read_only_fields = fields

    def get_plans(self, obj):
        return LAUNCH_PLANS


class DoctorSubscriptionPlanSerializer(serializers.Serializer):
    tier = serializers.ChoiceField(choices=('STARTER', 'PRO', 'HOSPITAL'))
    cycle = serializers.ChoiceField(
        choices=('MONTHLY', 'HALF_YEARLY', 'ANNUAL')
    )


class DoctorSubscriptionActivateSerializer(DoctorSubscriptionPlanSerializer):
    payment_ref = serializers.CharField(max_length=160, trim_whitespace=True)
    razorpay_order_id = serializers.CharField(
        max_length=120, required=False, allow_blank=True
    )
    razorpay_payment_id = serializers.CharField(
        max_length=120, required=False, allow_blank=True
    )
    razorpay_signature = serializers.CharField(
        max_length=256, required=False, allow_blank=True
    )

    def validate_payment_ref(self, value):
        cleaned = (value or '').strip()
        if len(cleaned) < 4:
            raise serializers.ValidationError('A valid payment reference is required.')
        return cleaned


class AdminDoctorProfileSerializer(DoctorProfileSerializer):
    certificate_available = serializers.SerializerMethodField()
    certificate_url = serializers.SerializerMethodField()
    certificate_mime_type = serializers.SerializerMethodField()
    council_registry_links = serializers.SerializerMethodField()

    class Meta(DoctorProfileSerializer.Meta):
        fields = [
            *DoctorProfileSerializer.Meta.fields,
            'certificate_available',
            'certificate_url',
            'certificate_mime_type',
            'certificate_sha256',
            'certificate_uploaded_at',
            'certificate_purged_at',
            'anti_quackery_declared',
            'council_registry_links',
        ]
        read_only_fields = fields

    def get_certificate_available(self, obj):
        return bool(obj.certificate_file)

    def get_certificate_url(self, obj):
        if not obj.certificate_file:
            return None
        return reverse(
            'admin-doctor-certificate',
            kwargs={'doctor_id': obj.id},
        )

    def get_certificate_mime_type(self, obj):
        if not obj.certificate_file:
            return ''
        return mimetypes.guess_type(obj.certificate_file.name)[0] or ''

    def get_council_registry_links(self, obj):
        return official_registry_links(obj)


class ClinicStaffSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source='user.email', read_only=True)

    class Meta:
        model = ClinicStaff
        fields = ['id', 'staff_name', 'email', 'is_active', 'created_at']
        read_only_fields = fields


class ClinicPublicSerializer(serializers.ModelSerializer):
    doctor = DoctorProfileSerializer(read_only=True)
    live_queue = serializers.SerializerMethodField()

    class Meta:
        model = ClinicWorkspace
        fields = [
            'clinic_name',
            'slug',
            'tagline',
            'address',
            'state',
            'district',
            'taluka',
            'city',
            'opd_timings',
            'consultation_fee',
            'theme_color',
            'google_maps_url',
            'clinic_upi_id',
            'is_active',
            'doctor',
            'live_queue',
        ]
        read_only_fields = fields

    def get_live_queue(self, obj):
        return _public_live_queue(obj.doctor)


class ClinicWorkspaceSerializer(ClinicPublicSerializer):
    staff = ClinicStaffSerializer(many=True, read_only=True)
    print_mode_label = serializers.CharField(
        source='get_print_mode_display',
        read_only=True,
    )
    signature_available = serializers.SerializerMethodField()
    stamp_available = serializers.SerializerMethodField()
    signature_url = serializers.SerializerMethodField()
    stamp_url = serializers.SerializerMethodField()

    class Meta(ClinicPublicSerializer.Meta):
        fields = [
            *ClinicPublicSerializer.Meta.fields,
            'staff',
            'print_mode',
            'print_mode_label',
            'signature_available',
            'stamp_available',
            'signature_url',
            'stamp_url',
            'created_at',
            'updated_at',
        ]
        read_only_fields = fields

    def get_signature_available(self, obj):
        return bool(obj.signature_file)

    def get_stamp_available(self, obj):
        return bool(obj.stamp_file)

    def get_signature_url(self, obj):
        if not obj.signature_file:
            return None
        return reverse(
            'clinic-workspace-asset',
            kwargs={'asset_kind': 'signature'},
        )

    def get_stamp_url(self, obj):
        if not obj.stamp_file:
            return None
        return reverse(
            'clinic-workspace-asset',
            kwargs={'asset_kind': 'stamp'},
        )


class ClinicWorkspaceUpdateSerializer(serializers.ModelSerializer):
    signature_file = serializers.FileField(required=False, write_only=True)
    stamp_file = serializers.FileField(required=False, write_only=True)

    class Meta:
        model = ClinicWorkspace
        fields = [
            'clinic_name',
            'tagline',
            'address',
            'state',
            'district',
            'taluka',
            'city',
            'opd_timings',
            'consultation_fee',
            'theme_color',
            'google_maps_url',
            'clinic_upi_id',
            'is_active',
            'print_mode',
            'signature_file',
            'stamp_file',
        ]

    def validate_clinic_upi_id(self, value):
        value = (value or '').strip()
        if value and not re.fullmatch(
            r'^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$',
            value,
        ):
            raise serializers.ValidationError(
                'Enter a valid UPI ID, e.g. clinic@okicici.'
            )
        return value

    def validate_theme_color(self, value):
        if value and not re.fullmatch(r'#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})', value):
            raise serializers.ValidationError('Enter a valid hex colour, e.g. #0F766E.')
        return value

    def validate_signature_file(self, value):
        try:
            return validate_clinic_asset_upload(value, 'Signature')
        except UploadValidationError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_stamp_file(self, value):
        try:
            return validate_clinic_asset_upload(value, 'Clinic stamp')
        except UploadValidationError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def update(self, instance, validated_data):
        signature = validated_data.pop('signature_file', None)
        stamp = validated_data.pop('stamp_file', None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        if signature is not None:
            if instance.signature_file:
                instance.signature_file.delete(save=False)
            instance.signature_file.save(
                signature.stored_name,
                ContentFile(signature.content),
                save=False,
            )
            instance.signature_mime_type = signature.mime_type
        if stamp is not None:
            if instance.stamp_file:
                instance.stamp_file.delete(save=False)
            instance.stamp_file.save(
                stamp.stored_name,
                ContentFile(stamp.content),
                save=False,
            )
            instance.stamp_mime_type = stamp.mime_type
        instance.save()
        return instance


class HospitalMembershipSerializer(serializers.ModelSerializer):
    hospital_id = serializers.UUIDField(read_only=True)
    hospital_name = serializers.CharField(source='hospital.name', read_only=True)
    hospital_slug = serializers.CharField(source='hospital.slug', read_only=True)
    hospital_city = serializers.CharField(source='hospital.city', read_only=True)
    md_doctor_id = serializers.UUIDField(
        source='hospital.md_doctor_id',
        read_only=True,
    )
    md_doctor_name = serializers.CharField(
        source='hospital.md_doctor.full_name',
        read_only=True,
    )
    doctor_id = serializers.UUIDField(read_only=True)
    doctor_name = serializers.CharField(source='doctor.full_name', read_only=True)
    doctor_specialty = serializers.CharField(
        source='doctor.specialty',
        read_only=True,
    )
    doctor_council_reg_no = serializers.CharField(
        source='doctor.council_reg_no',
        read_only=True,
    )
    status_label = serializers.CharField(
        source='get_status_display',
        read_only=True,
    )

    class Meta:
        model = HospitalAssociateMembership
        fields = [
            'id',
            'hospital_id',
            'hospital_name',
            'hospital_slug',
            'hospital_city',
            'md_doctor_id',
            'md_doctor_name',
            'doctor_id',
            'doctor_name',
            'doctor_specialty',
            'doctor_council_reg_no',
            'department',
            'status',
            'status_label',
            'invited_at',
            'accepted_at',
        ]
        read_only_fields = fields


class HospitalOrganizationSerializer(serializers.ModelSerializer):
    md_doctor_id = serializers.UUIDField(read_only=True)
    md_doctor = DoctorProfileSerializer(read_only=True)
    associates = HospitalMembershipSerializer(
        source='associate_memberships',
        many=True,
        read_only=True,
    )
    stamp_available = serializers.SerializerMethodField()

    class Meta:
        model = HospitalOrganization
        fields = [
            'id',
            'name',
            'slug',
            'md_doctor_id',
            'md_doctor',
            'city',
            'address',
            'hospital_upi_id',
            'stamp_available',
            'created_at',
            'associates',
        ]
        read_only_fields = fields

    def get_stamp_available(self, obj):
        return bool(obj.stamp_file)


class HospitalPublicDoctorSerializer(serializers.ModelSerializer):
    doctor_id = serializers.UUIDField(read_only=True)
    doctor_name = serializers.CharField(source='doctor.full_name', read_only=True)
    doctor_specialty = serializers.CharField(
        source='doctor.specialty',
        read_only=True,
    )
    medical_system = serializers.CharField(
        source='doctor.medical_system',
        read_only=True,
    )
    medical_system_display = serializers.CharField(
        source='doctor.get_medical_system_display',
        read_only=True,
    )
    council_reg_no = serializers.CharField(
        source='doctor.council_reg_no',
        read_only=True,
    )
    consultation_fee = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        source='doctor.consultation_fee',
        read_only=True,
    )
    verification_status = serializers.CharField(
        source='doctor.verification_status',
        read_only=True,
    )
    verification_status_display = serializers.CharField(
        source='doctor.get_verification_status_display',
        read_only=True,
    )
    status_label = serializers.CharField(
        source='get_status_display',
        read_only=True,
    )
    clinic_slug = serializers.SerializerMethodField()
    live_queue = serializers.SerializerMethodField()

    class Meta:
        model = HospitalAssociateMembership
        fields = [
            'id',
            'doctor_id',
            'doctor_name',
            'doctor_specialty',
            'medical_system',
            'medical_system_display',
            'council_reg_no',
            'consultation_fee',
            'verification_status',
            'verification_status_display',
            'department',
            'status',
            'status_label',
            'clinic_slug',
            'live_queue',
        ]
        read_only_fields = fields

    def get_clinic_slug(self, obj):
        try:
            return obj.doctor.clinic.slug
        except ObjectDoesNotExist:
            return ''

    def get_live_queue(self, obj):
        return _public_live_queue(obj.doctor, hospital=obj.hospital)


class HospitalPublicSerializer(serializers.ModelSerializer):
    md_doctor = DoctorProfileSerializer(read_only=True)
    specialties = serializers.SerializerMethodField()
    associates = serializers.SerializerMethodField()
    live_queue = serializers.SerializerMethodField()

    class Meta:
        model = HospitalOrganization
        fields = [
            'id',
            'name',
            'slug',
            'city',
            'address',
            'hospital_upi_id',
            'md_doctor',
            'specialties',
            'associates',
            'live_queue',
        ]
        read_only_fields = fields

    def _active_associates(self, obj):
        return [
            membership
            for membership in obj.associate_memberships.all()
            if membership.status == HospitalAssociateMembership.Status.ACTIVE
            and membership.doctor.is_active
        ]

    def get_specialties(self, obj):
        labels = []
        md_specialty = (obj.md_doctor.specialty or '').strip()
        if md_specialty:
            labels.append(md_specialty)
        for membership in self._active_associates(obj):
            label = (membership.department or '').strip()
            if label and label not in labels:
                labels.append(label)
        return labels

    def get_associates(self, obj):
        return HospitalPublicDoctorSerializer(
            self._active_associates(obj),
            many=True,
        ).data

    def get_live_queue(self, obj):
        today = timezone.localdate()
        slots = ConsultationSlot.objects.filter(
            hospital=obj,
            slot_time__date=today,
        )
        waiting = slots.filter(
            queue_status=ConsultationSlot.QueueStatus.WAITING
        ).count()
        in_consult = slots.filter(
            queue_status=ConsultationSlot.QueueStatus.IN_CONSULT
        ).count()
        return {
            'date': today.isoformat(),
            'waiting_count': waiting,
            'in_consult_count': in_consult,
            'completed_count': slots.filter(
                queue_status=ConsultationSlot.QueueStatus.COMPLETED
            ).count(),
            'next_token': waiting + 1,
            'estimated_wait_mins': waiting * 15,
        }


class HospitalCreateSerializer(serializers.ModelSerializer):
    stamp_file = serializers.FileField(
        required=False,
        allow_null=True,
        write_only=True,
    )

    class Meta:
        model = HospitalOrganization
        fields = ['name', 'city', 'address', 'hospital_upi_id', 'stamp_file']

    def validate_hospital_upi_id(self, value):
        value = (value or '').strip()
        if value and not re.fullmatch(
            r'^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$',
            value,
        ):
            raise serializers.ValidationError(
                'Enter a valid UPI ID, e.g. hospital@okicici.'
            )
        return value

    def validate_stamp_file(self, value):
        if value is None:
            return value
        try:
            return validate_clinic_asset_upload(value, 'Hospital stamp')
        except UploadValidationError as exc:
            raise serializers.ValidationError(str(exc)) from exc


class HospitalInviteSerializer(serializers.Serializer):
    council_reg_no = serializers.CharField(
        max_length=60,
        required=False,
        allow_blank=True,
    )
    email = serializers.EmailField(required=False, allow_blank=True)
    department = serializers.CharField(
        max_length=120,
        required=False,
        allow_blank=True,
    )

    def validate(self, attrs):
        council_reg_no = (attrs.get('council_reg_no') or '').strip()
        email = (attrs.get('email') or '').strip()
        if not council_reg_no and not email:
            raise serializers.ValidationError(
                'Enter the doctor council registration number or email.'
            )
        attrs['council_reg_no'] = council_reg_no
        attrs['email'] = email
        attrs['department'] = (
            (attrs.get('department') or '').strip() or 'General Medicine'
        )
        return attrs
