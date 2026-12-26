import uuid
from urllib.parse import quote_plus

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone
from django.utils.text import slugify

from .subscriptions import default_trial_ends_at


COUNCIL_REG_DUPLICATE_MESSAGE = (
    'This Medical Council Registration Number is already registered'
)


def normalize_location_name(value):
    cleaned = ' '.join((value or '').strip().split())
    return cleaned.title() if cleaned else ''


def build_google_maps_search_url(clinic_name, address='', city='', state=''):
    parts = []
    for value in (clinic_name, address, city, state):
        cleaned = ' '.join(str(value or '').split())
        if cleaned and cleaned not in parts:
            parts.append(cleaned)
    query = quote_plus(', '.join(parts))
    return f'https://www.google.com/maps/search/?api=1&query={query}'


def default_slot_durations():
    return [15, 30, 45, 60]


class DoctorProfile(models.Model):
    """Verified-by-platform-admin doctor directory entry (no government claim)."""

    class MedicalSystem(models.TextChoices):
        ALLOPATHY = 'ALLOPATHY', 'Allopathy'
        HOMEOPATHY = 'HOMEOPATHY', 'Homeopathy'
        AYURVEDA = 'AYURVEDA', 'Ayurveda'
        UNANI = 'UNANI', 'Unani'
        SIDDHA = 'SIDDHA', 'Siddha'
        NATUROPATHY = 'NATUROPATHY', 'Naturopathy & Yoga'
        OSTEOPATHY = 'OSTEOPATHY', 'Osteopathy'
        CHIROPRACTIC = 'CHIROPRACTIC', 'Chiropractic'
        TCM = 'TCM', 'Traditional Chinese Medicine'
        DENTISTRY = 'DENTISTRY', 'Dentistry'
        VETERINARY = 'VETERINARY', 'Veterinary Medicine'
        PHYSIOTHERAPY = 'PHYSIOTHERAPY', 'Physiotherapy'
        GENERAL = 'GENERAL', 'General & Primary Care'

    class VerificationStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        DOCUMENTS_REVIEWED_BY_ADMIN = (
            'DOCUMENTS_REVIEWED_BY_ADMIN',
            'Documents Reviewed by Platform Admin',
        )
        REJECTED = 'REJECTED', 'Rejected'

    class SubscriptionTier(models.TextChoices):
        TRIAL = 'TRIAL', '30-Day Free Trial'
        STARTER = 'STARTER', 'Clinic Starter'
        PRO = 'PRO', 'Clinic Pro'
        HOSPITAL = 'HOSPITAL', 'Hospital Hub'

    class BillingCycle(models.TextChoices):
        TRIAL = 'TRIAL', 'Trial'
        MONTHLY = 'MONTHLY', 'Monthly'
        HALF_YEARLY = 'HALF_YEARLY', '6 Months'
        ANNUAL = 'ANNUAL', '1 Year'

    class SubscriptionStatus(models.TextChoices):
        ACTIVE = 'ACTIVE', 'Active'
        EXPIRED = 'EXPIRED', 'Expired'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    full_name = models.CharField(max_length=150)
    email = models.EmailField(unique=True)
    medical_system = models.CharField(max_length=120, choices=MedicalSystem.choices)
    specialty = models.CharField(max_length=120)
    clinic_city = models.CharField(max_length=120, blank=True, default="")
    council_reg_no = models.CharField(max_length=60, unique=True)
    certificate_file = models.FileField(
        upload_to='doctor_certificates/',
        blank=True,
    )
    certificate_sha256 = models.CharField(max_length=64, blank=True, default='')
    certificate_uploaded_at = models.DateTimeField(null=True, blank=True)
    certificate_purged_at = models.DateTimeField(null=True, blank=True)
    anti_quackery_declared = models.BooleanField(default=False)
    consultation_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    slot_durations = models.JSONField(default=default_slot_durations)
    verification_status = models.CharField(
        max_length=40,
        choices=VerificationStatus.choices,
        default=VerificationStatus.PENDING,
    )
    is_active = models.BooleanField(default=True)
    subscription_tier = models.CharField(
        max_length=20,
        choices=SubscriptionTier.choices,
        default=SubscriptionTier.TRIAL,
    )
    billing_cycle = models.CharField(
        max_length=20,
        choices=BillingCycle.choices,
        default=BillingCycle.TRIAL,
    )
    trial_ends_at = models.DateTimeField(default=default_trial_ends_at)
    subscription_expires_at = models.DateTimeField(null=True, blank=True)
    subscription_status = models.CharField(
        max_length=20,
        choices=SubscriptionStatus.choices,
        default=SubscriptionStatus.ACTIVE,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def trial_days_remaining(self):
        if not self.trial_ends_at:
            return 0
        seconds = (self.trial_ends_at - timezone.now()).total_seconds()
        return max(0, int((seconds + 86399) // 86400))

    @property
    def subscription_active(self):
        if self.subscription_status != self.SubscriptionStatus.ACTIVE:
            return False
        now = timezone.now()
        if self.subscription_expires_at and self.subscription_expires_at > now:
            return True
        return bool(self.trial_ends_at and self.trial_ends_at > now)

    class Meta:
        db_table = 'doctors_doctor_profile'
        ordering = ['created_at', 'full_name']
        constraints = [
            models.UniqueConstraint(
                Lower('council_reg_no'),
                name='uniq_doctor_council_reg_no_ci',
            ),
        ]

    def save(self, *args, **kwargs):
        self.council_reg_no = (self.council_reg_no or '').strip()
        duplicate = (
            DoctorProfile.objects.exclude(pk=self.pk)
            .filter(council_reg_no__iexact=self.council_reg_no)
            .exists()
        )
        if self.council_reg_no and duplicate:
            raise ValidationError(
                {'council_reg_no': COUNCIL_REG_DUPLICATE_MESSAGE}
            )
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.full_name} — {self.get_medical_system_display()}"


class ClinicWorkspace(models.Model):
    class PrintMode(models.TextChoices):
        FULL_DIGITAL_LETTERHEAD = (
            'FULL_DIGITAL_LETTERHEAD',
            'Full digital letterhead',
        )
        PRE_PRINTED_A4_MARGIN = (
            'PRE_PRINTED_A4_MARGIN',
            'Pre-printed A4 margin',
        )

    doctor = models.OneToOneField(
        DoctorProfile,
        on_delete=models.CASCADE,
        related_name='clinic',
    )
    clinic_name = models.CharField(max_length=160)
    slug = models.SlugField(unique=True, max_length=180)
    tagline = models.CharField(max_length=200, blank=True)
    address = models.TextField(blank=True)
    state = models.CharField(max_length=100, blank=True, default='Maharashtra')
    district = models.CharField(max_length=100, blank=True, default='')
    taluka = models.CharField(max_length=100, blank=True, default='')
    city = models.CharField(max_length=100, blank=True, default='')
    opd_timings = models.CharField(max_length=160, blank=True, default='')
    consultation_fee = models.PositiveIntegerField(default=300)
    theme_color = models.CharField(max_length=20, default='#0F766E')
    google_maps_url = models.URLField(max_length=500, blank=True, default='')
    clinic_upi_id = models.CharField(max_length=320, blank=True, default='')
    signature_file = models.FileField(
        upload_to='clinic_assets/signatures/',
        blank=True,
    )
    signature_mime_type = models.CharField(max_length=40, blank=True, default='')
    stamp_file = models.FileField(
        upload_to='clinic_assets/stamps/',
        blank=True,
    )
    stamp_mime_type = models.CharField(max_length=40, blank=True, default='')
    print_mode = models.CharField(
        max_length=40,
        choices=PrintMode.choices,
        default=PrintMode.FULL_DIGITAL_LETTERHEAD,
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'doctors_clinic_workspace'
        ordering = ['created_at', 'clinic_name']

    def save(self, *args, **kwargs):
        self.state = normalize_location_name(self.state) or 'Maharashtra'
        self.district = normalize_location_name(self.district)
        self.taluka = normalize_location_name(self.taluka)
        self.city = normalize_location_name(self.city)
        maps_url = (self.google_maps_url or '').strip()
        if not maps_url:
            maps_url = build_google_maps_search_url(
                self.clinic_name,
                self.address,
                self.city,
                self.state,
            )
        self.google_maps_url = maps_url
        base = slugify(self.slug or self.clinic_name or f'{self.doctor.full_name} Clinic')
        candidate = base or 'clinic'
        suffix = 2
        queryset = ClinicWorkspace.objects.exclude(id=self.id)
        while queryset.filter(slug=candidate).exists():
            candidate = f'{base or "clinic"}-{suffix}'
            suffix += 1
        self.slug = candidate
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.clinic_name} — {self.doctor.full_name}'


class ClinicStaff(models.Model):
    user = models.OneToOneField(
        'accounts.PlatformUser',
        on_delete=models.CASCADE,
        related_name='clinic_staff',
    )
    clinic_workspace = models.ForeignKey(
        ClinicWorkspace,
        on_delete=models.CASCADE,
        related_name='staff',
    )
    staff_name = models.CharField(max_length=150)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'doctors_clinic_staff'
        ordering = ['created_at', 'staff_name']

    def __str__(self):
        return f'{self.staff_name} — {self.clinic_workspace.clinic_name}'


class HospitalOrganization(models.Model):
    """A multi-doctor hospital workspace led by one verified Hospital MD."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=180)
    slug = models.SlugField(unique=True, max_length=200)
    md_doctor = models.ForeignKey(
        DoctorProfile,
        on_delete=models.PROTECT,
        related_name='led_hospitals',
    )
    city = models.CharField(max_length=120, blank=True, default='')
    address = models.TextField(blank=True, default='')
    hospital_upi_id = models.CharField(max_length=320, blank=True, default='')
    stamp_file = models.FileField(
        upload_to='hospital_assets/stamps/',
        blank=True,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'doctors_hospital_organization'
        ordering = ['created_at', 'name']

    def save(self, *args, **kwargs):
        base = slugify(self.slug or self.name or 'hospital')
        candidate = base or 'hospital'
        suffix = 2
        queryset = HospitalOrganization.objects.exclude(id=self.id)
        while queryset.filter(slug=candidate).exists():
            candidate = f'{base or "hospital"}-{suffix}'
            suffix += 1
        self.slug = candidate
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.name} — {self.md_doctor.full_name}'


class HospitalAssociateMembership(models.Model):
    class Status(models.TextChoices):
        INVITED = 'INVITED', 'Invited'
        ACTIVE = 'ACTIVE', 'Active'
        REVOKED = 'REVOKED', 'Revoked'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    hospital = models.ForeignKey(
        HospitalOrganization,
        on_delete=models.CASCADE,
        related_name='associate_memberships',
    )
    doctor = models.ForeignKey(
        DoctorProfile,
        on_delete=models.CASCADE,
        related_name='hospital_memberships',
    )
    department = models.CharField(max_length=120, blank=True, default='')
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.INVITED,
        db_index=True,
    )
    invited_at = models.DateTimeField(auto_now_add=True)
    accepted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'doctors_hospital_associate_membership'
        ordering = ['invited_at']
        constraints = [
            models.UniqueConstraint(
                fields=['hospital', 'doctor'],
                name='unique_hospital_associate_doctor',
            ),
        ]

    def __str__(self):
        return f'{self.doctor.full_name} — {self.hospital.name} ({self.status})'


class PublicClinicDirectory(models.Model):
    external_id = models.CharField(max_length=120, unique=True)
    name = models.CharField(max_length=255, db_index=True)
    specialty = models.CharField(max_length=120, default='General Clinic')
    medical_system = models.CharField(max_length=50, default='ALLOPATHY')
    address = models.TextField(blank=True, default='')
    city = models.CharField(max_length=120, blank=True, default='', db_index=True)
    taluka = models.CharField(max_length=120, blank=True, default='', db_index=True)
    district = models.CharField(max_length=120, blank=True, default='', db_index=True)
    state = models.CharField(max_length=120, blank=True, default='', db_index=True)
    pincode = models.CharField(max_length=12, blank=True, default='', db_index=True)
    latitude = models.FloatField(null=True, blank=True)
    longitude = models.FloatField(null=True, blank=True)
    google_maps_url = models.URLField(max_length=500, blank=True, default='')
    source = models.CharField(max_length=50, default='OSM_INDIA')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'doctors_public_clinic_directory'

    def __str__(self):
        place = self.city or self.district or self.state
        return f'{self.name} - {place}' if place else self.name
