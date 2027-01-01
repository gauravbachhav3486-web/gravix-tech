import mimetypes
import re

from django.core.exceptions import ObjectDoesNotExist
from django.core.files.base import ContentFile
from django.urls import reverse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied

from accounts.services import normalize_indian_mobile
from consultations.models import ConsultationSlot, doctor_token_prefix
from reports_ai.services import UploadValidationError

from .credentialing import process_certificate_upload
from .models import (
    COUNCIL_REG_DUPLICATE_MESSAGE,
    ClinicStaff,
    ClinicWorkspace,
    DoctorProfile,
    HospitalAssociateMembership,
    HospitalOrganization,
)
from .services import official_registry_links, validate_clinic_asset_upload
from .subscriptions import LAUNCH_PLANS


VERIFIED_CREDENTIAL_LOCK_MESSAGE = (
    'Verified degree is locked. Submit a Qualification Upgrade Request '
    'with certificate proof.'
)
UPI_ID_PATTERN = r'^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$'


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
    live_opd_status_display = serializers.CharField(
        source='get_live_opd_status_display',
        read_only=True,
    )
    council_reg_number = serializers.CharField(
        source='council_reg_no',
        read_only=True,
    )

    class Meta:
        model = DoctorProfile
        fields = [
            'id',
            'full_name',
            'email',
            'medical_system',
            'medical_system_display',
            'specialty',
            'qualification',
            'council_reg_no',
            'council_reg_number',
            'consultation_fee',
            'slot_durations',
            'verification_status',
            'verification_status_display',
            'is_verified',
            'live_opd_status',
            'live_opd_status_display',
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
    pending_qualification_doc_available = serializers.SerializerMethodField()
    pending_qualification_doc_url = serializers.SerializerMethodField()
    pending_qualification_doc_mime_type = serializers.SerializerMethodField()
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
            'pending_qualification',
            'pending_council_reg_number',
            'pending_qualification_doc_available',
            'pending_qualification_doc_url',
            'pending_qualification_doc_mime_type',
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

    def get_pending_qualification_doc_available(self, obj):
        return bool(obj.pending_qualification_doc)

    def get_pending_qualification_doc_url(self, obj):
        if not obj.pending_qualification_doc:
            return None
        return reverse(
            'admin-doctor-qualification-doc',
            kwargs={'doctor_id': obj.id},
        )

    def get_pending_qualification_doc_mime_type(self, obj):
        if not obj.pending_qualification_doc:
            return ''
        return mimetypes.guess_type(obj.pending_qualification_doc.name)[0] or ''

    def get_council_registry_links(self, obj):
        return official_registry_links(obj)


class DoctorSelfProfileSerializer(DoctorProfileSerializer):
    phone_number = serializers.CharField(read_only=True)
    avatar_url = serializers.SerializerMethodField()
    clinic_name = serializers.SerializerMethodField()
    clinic_address = serializers.SerializerMethodField()
    upi_id = serializers.SerializerMethodField()
    clinic_upi_id = serializers.SerializerMethodField()
    signature_text = serializers.CharField(read_only=True)
    stamp_text = serializers.CharField(read_only=True)
    pending_qualification_doc_available = serializers.SerializerMethodField()
    pending_qualification_doc_url = serializers.SerializerMethodField()
    pending_qualification_doc_mime_type = serializers.SerializerMethodField()
    signature_available = serializers.SerializerMethodField()
    stamp_available = serializers.SerializerMethodField()

    class Meta(DoctorProfileSerializer.Meta):
        fields = [
            *DoctorProfileSerializer.Meta.fields,
            'phone_number',
            'avatar_url',
            'clinic_name',
            'clinic_address',
            'upi_id',
            'clinic_upi_id',
            'signature_text',
            'stamp_text',
            'pending_qualification',
            'pending_council_reg_number',
            'pending_qualification_doc_available',
            'pending_qualification_doc_url',
            'pending_qualification_doc_mime_type',
            'signature_available',
            'stamp_available',
        ]
        read_only_fields = fields

    def _workspace(self, obj):
        try:
            return obj.clinic
        except ObjectDoesNotExist:
            return None

    def get_avatar_url(self, obj):
        if not obj.avatar:
            return None
        return reverse('doctor-self-avatar')

    def get_clinic_name(self, obj):
        workspace = self._workspace(obj)
        return workspace.clinic_name if workspace else f'{obj.full_name} Clinic'

    def get_clinic_address(self, obj):
        workspace = self._workspace(obj)
        return workspace.address if workspace else ''

    def get_upi_id(self, obj):
        workspace = self._workspace(obj)
        return workspace.clinic_upi_id if workspace else ''

    def get_clinic_upi_id(self, obj):
        return self.get_upi_id(obj)

    def get_pending_qualification_doc_available(self, obj):
        return bool(obj.pending_qualification_doc)

    def get_pending_qualification_doc_url(self, obj):
        if not obj.pending_qualification_doc:
            return None
        return reverse('doctor-self-qualification-doc')

    def get_pending_qualification_doc_mime_type(self, obj):
        if not obj.pending_qualification_doc:
            return ''
        return mimetypes.guess_type(obj.pending_qualification_doc.name)[0] or ''

    def get_signature_available(self, obj):
        workspace = self._workspace(obj)
        return bool(workspace and workspace.signature_file)

    def get_stamp_available(self, obj):
        workspace = self._workspace(obj)
        return bool(workspace and workspace.stamp_file)


class DoctorProfileUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=False,
    )
    qualification = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True,
    )
    council_reg_no = serializers.CharField(
        max_length=60,
        required=False,
        allow_blank=False,
    )
    specialty = serializers.CharField(
        max_length=120,
        required=False,
        allow_blank=False,
    )
    live_opd_status = serializers.ChoiceField(
        choices=DoctorProfile.LiveOpdStatus.choices,
        required=False,
    )
    consultation_fee = serializers.DecimalField(
        max_digits=10,
        decimal_places=2,
        min_value=0,
        required=False,
    )
    phone_number = serializers.CharField(
        max_length=20,
        required=False,
        allow_blank=True,
    )
    clinic_name = serializers.CharField(
        max_length=160,
        required=False,
        allow_blank=False,
    )
    clinic_address = serializers.CharField(
        max_length=2000,
        required=False,
        allow_blank=True,
    )
    upi_id = serializers.CharField(
        max_length=320,
        required=False,
        allow_blank=True,
    )
    signature_text = serializers.CharField(
        max_length=200,
        required=False,
        allow_blank=True,
    )
    stamp_text = serializers.CharField(
        max_length=200,
        required=False,
        allow_blank=True,
    )
    avatar = serializers.FileField(required=False)
    signature_file = serializers.FileField(required=False, write_only=True)
    stamp_file = serializers.FileField(required=False, write_only=True)

    def to_internal_value(self, data):
        if hasattr(data, 'copy'):
            mutable = data.copy()
        else:
            mutable = dict(data)
        if 'council_reg_number' in mutable:
            alias_value = mutable.pop('council_reg_number')
            if 'council_reg_no' not in mutable:
                mutable['council_reg_no'] = alias_value
        if 'clinic_upi_id' in mutable:
            alias_value = mutable.pop('clinic_upi_id')
            if 'upi_id' not in mutable:
                mutable['upi_id'] = alias_value
        if 'address' in mutable:
            alias_value = mutable.pop('address')
            if 'clinic_address' not in mutable:
                mutable['clinic_address'] = alias_value
        return super().to_internal_value(mutable)

    def validate_upi_id(self, value):
        value = (value or '').strip()
        if value and not re.fullmatch(UPI_ID_PATTERN, value):
            raise serializers.ValidationError(
                'Enter a valid UPI ID, e.g. clinic@okicici.'
            )
        return value

    def validate_phone_number(self, value):
        value = (value or '').strip()
        if not value:
            return ''
        normalized = normalize_indian_mobile(value)
        if normalized is None:
            raise serializers.ValidationError(
                'Enter a valid 10-digit Indian mobile number.'
            )
        return normalized

    def validate_clinic_address(self, value):
        return (value or '').strip()

    def validate_avatar(self, value):
        if value is None:
            return value
        try:
            return validate_clinic_asset_upload(value, 'Profile photo')
        except UploadValidationError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_signature_file(self, value):
        if value is None:
            return value
        try:
            return validate_clinic_asset_upload(value, 'Signature')
        except UploadValidationError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate_stamp_file(self, value):
        if value is None:
            return value
        try:
            return validate_clinic_asset_upload(value, 'Clinic stamp')
        except UploadValidationError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate(self, attrs):
        doctor = self.instance
        if doctor.is_verified:
            locked = (
                ('qualification', 'qualification'),
                ('council_reg_no', 'council_reg_no'),
                ('full_name', 'full_name'),
            )
            for field, attr in locked:
                if attr not in attrs:
                    continue
                current = str(getattr(doctor, field) or '').strip()
                incoming = str(attrs.get(attr) or '').strip()
                if incoming != current:
                    raise PermissionDenied(VERIFIED_CREDENTIAL_LOCK_MESSAGE)
        new_reg = attrs.get('council_reg_no')
        if new_reg and new_reg.lower() != (doctor.council_reg_no or '').lower():
            if (
                DoctorProfile.objects.exclude(pk=doctor.pk)
                .filter(council_reg_no__iexact=new_reg)
                .exists()
            ):
                raise serializers.ValidationError(
                    {'council_reg_no': COUNCIL_REG_DUPLICATE_MESSAGE}
                )
        for field in ('full_name', 'specialty', 'clinic_name'):
            if field in attrs:
                attrs[field] = (attrs[field] or '').strip()
                if not attrs[field]:
                    raise serializers.ValidationError(
                        {field: 'This field may not be blank.'}
                    )
        for field in ('qualification', 'signature_text', 'stamp_text'):
            if field in attrs:
                attrs[field] = (attrs[field] or '').strip()
        return attrs

    def update(self, instance, validated_data):
        clinic_keys = {
            'clinic_name',
            'clinic_address',
            'upi_id',
            'signature_file',
            'stamp_file',
        }
        workspace = None
        try:
            workspace = instance.clinic
        except ObjectDoesNotExist:
            workspace = None
        fee = validated_data.get('consultation_fee')
        workspace_changed = False
        if workspace is None and (
            any(key in validated_data for key in clinic_keys) or fee is not None
        ):
            workspace = ClinicWorkspace(
                doctor=instance,
                clinic_name=f'{instance.full_name} Clinic'[:160],
                city=instance.clinic_city,
                consultation_fee=int(instance.consultation_fee or 300),
            )
            workspace_changed = True

        if workspace is not None:
            clinic_name = validated_data.pop('clinic_name', None)
            clinic_address = validated_data.pop('clinic_address', None)
            upi_id = validated_data.pop('upi_id', None)
            signature_file = validated_data.pop('signature_file', None)
            stamp_file = validated_data.pop('stamp_file', None)
            if clinic_name is not None:
                workspace.clinic_name = clinic_name
                workspace_changed = True
            if clinic_address is not None:
                workspace.address = clinic_address
                workspace_changed = True
            if upi_id is not None:
                workspace.clinic_upi_id = upi_id
                workspace_changed = True
            if fee is not None:
                workspace.consultation_fee = int(fee)
                workspace_changed = True
            if signature_file is not None:
                if workspace.signature_file:
                    workspace.signature_file.delete(save=False)
                workspace.signature_file.save(
                    signature_file.stored_name,
                    ContentFile(signature_file.content),
                    save=False,
                )
                workspace.signature_mime_type = signature_file.mime_type
                workspace_changed = True
            if stamp_file is not None:
                if workspace.stamp_file:
                    workspace.stamp_file.delete(save=False)
                workspace.stamp_file.save(
                    stamp_file.stored_name,
                    ContentFile(stamp_file.content),
                    save=False,
                )
                workspace.stamp_mime_type = stamp_file.mime_type
                workspace_changed = True
            if workspace_changed:
                workspace.save()

        avatar = validated_data.pop('avatar', None)
        if avatar is not None:
            if instance.avatar:
                instance.avatar.delete(save=False)
            instance.avatar.save(
                avatar.stored_name,
                ContentFile(avatar.content),
                save=False,
            )
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        return instance


class QualificationUpgradeSerializer(serializers.Serializer):
    new_qualification = serializers.CharField(
        max_length=150,
        allow_blank=False,
    )
    new_council_reg = serializers.CharField(
        max_length=100,
        allow_blank=False,
    )
    certificate_file = serializers.FileField()

    def to_internal_value(self, data):
        if hasattr(data, 'copy'):
            mutable = data.copy()
        else:
            mutable = dict(data)
        if 'new_council_reg' not in mutable and 'new_council_reg_number' in mutable:
            mutable['new_council_reg'] = mutable.get('new_council_reg_number')
        if 'certificate_file' not in mutable:
            for alias in ('certificate', 'file', 'qualification_doc'):
                if alias in mutable:
                    mutable['certificate_file'] = mutable.get(alias)
                    break
        return super().to_internal_value(mutable)

    def validate_new_qualification(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError('Enter the new qualification.')
        return value

    def validate_new_council_reg(self, value):
        value = (value or '').strip()
        if not value:
            raise serializers.ValidationError(
                'Enter the new council registration number.'
            )
        return value

    def validate_certificate_file(self, value):
        try:
            return process_certificate_upload(value)
        except UploadValidationError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate(self, attrs):
        doctor = self.context.get('doctor')
        new_reg = attrs.get('new_council_reg', '')
        if doctor is not None and new_reg:
            same_as_current = (
                new_reg.lower() == (doctor.council_reg_no or '').lower()
            )
            same_as_pending = (
                new_reg.lower()
                == (doctor.pending_council_reg_number or '').lower()
            )
            if not same_as_current and not same_as_pending:
                if (
                    DoctorProfile.objects.exclude(pk=doctor.pk)
                    .filter(council_reg_no__iexact=new_reg)
                    .exists()
                ):
                    raise serializers.ValidationError(
                        {'new_council_reg': COUNCIL_REG_DUPLICATE_MESSAGE}
                    )
        return attrs


class ClinicStaffSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source='user.email', read_only=True)
    clinic_closing_time = serializers.TimeField(
        format='%H:%M',
        read_only=True,
    )
    clinic_closing_time_display = serializers.SerializerMethodField()

    class Meta:
        model = ClinicStaff
        fields = [
            'id',
            'staff_name',
            'email',
            'staff_phone',
            'invite_code',
            'clinic_closing_time',
            'clinic_closing_time_display',
            'desk_takeover_by_doctor',
            'is_active',
            'created_at',
        ]
        read_only_fields = fields

    def get_clinic_closing_time_display(self, obj):
        value = obj.clinic_closing_time
        return value.strftime('%H:%M') if value else ''


def _normalize_invite_code(value):
    cleaned = re.sub(r'\s+', '', str(value or '')).upper()
    if re.fullmatch(r'\d{4,6}', cleaned):
        cleaned = f'GRX-{cleaned}'
    if not re.fullmatch(r'GRX-\d{4,6}', cleaned):
        raise serializers.ValidationError(
            'Enter a valid clinic invite code, e.g. GRX-8492.'
        )
    return cleaned


class StaffInviteCreateSerializer(serializers.Serializer):
    staff_name = serializers.CharField(max_length=150, allow_blank=False)
    staff_phone = serializers.CharField(max_length=20, allow_blank=False)
    clinic_closing_time = serializers.TimeField(
        required=False,
        input_formats=['%H:%M', '%H:%M:%S', '%I:%M %p', '%I:%M%p'],
    )

    def validate_staff_name(self, value):
        cleaned = ' '.join((value or '').strip().split())
        if not cleaned:
            raise serializers.ValidationError('Staff name is required.')
        return cleaned

    def validate_staff_phone(self, value):
        normalized = normalize_indian_mobile(value)
        if normalized is None:
            raise serializers.ValidationError(
                'Enter a valid 10-digit Indian mobile number.'
            )
        return normalized


class StaffJoinSerializer(serializers.Serializer):
    invite_code = serializers.CharField(max_length=20, allow_blank=False)
    phone = serializers.CharField(max_length=20, allow_blank=False)
    password = serializers.CharField(
        max_length=128,
        allow_blank=False,
        write_only=True,
    )

    def validate_invite_code(self, value):
        return _normalize_invite_code(value)

    def validate_phone(self, value):
        normalized = normalize_indian_mobile(value)
        if normalized is None:
            raise serializers.ValidationError(
                'Enter a valid 10-digit Indian mobile number.'
            )
        return normalized

    def validate_password(self, value):
        password = value or ''
        if len(password) < 6:
            raise serializers.ValidationError(
                'Password must be at least 6 characters.'
            )
        return password


class DeskTakeoverSerializer(serializers.Serializer):
    desk_takeover_by_doctor = serializers.BooleanField(required=False)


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
    clinic_closing_time = serializers.TimeField(
        format='%H:%M',
        read_only=True,
    )
    clinic_closing_time_display = serializers.SerializerMethodField()
    active_staff_count = serializers.SerializerMethodField()
    desk_takeover_by_doctor = serializers.SerializerMethodField()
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
            'active_staff_count',
            'desk_takeover_by_doctor',
            'clinic_closing_time',
            'clinic_closing_time_display',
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

    def _active_staff(self, obj):
        return [staff for staff in obj.staff.all() if staff.is_active]

    def get_clinic_closing_time_display(self, obj):
        value = obj.clinic_closing_time
        return value.strftime('%H:%M') if value else ''

    def get_active_staff_count(self, obj):
        return len(self._active_staff(obj))

    def get_desk_takeover_by_doctor(self, obj):
        active_staff = self._active_staff(obj)
        if not active_staff:
            return False
        return all(staff.desk_takeover_by_doctor for staff in active_staff)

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
    clinic_closing_time = serializers.TimeField(
        required=False,
        input_formats=['%H:%M', '%H:%M:%S', '%I:%M %p', '%I:%M%p'],
    )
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
            'clinic_closing_time',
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
