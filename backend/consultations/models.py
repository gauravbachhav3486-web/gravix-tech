import re
import secrets
import uuid
from datetime import datetime, timedelta

from django.core.exceptions import PermissionDenied
from django.db import models, transaction
from django.utils import timezone

from doctors.models import DoctorProfile
from GravixHealth.security import sanitize_text, sanitize_value


TOKEN_HONORIFICS = {
    'dr',
    'doctor',
    'mr',
    'mrs',
    'ms',
    'miss',
    'prof',
    'professor',
    'shri',
    'smt',
}


def doctor_token_prefix(doctor_or_name):
    full_name = getattr(doctor_or_name, 'full_name', doctor_or_name) or ''
    words = re.findall(r'[^\W\d_]+', str(full_name), flags=re.UNICODE)
    surnames = [
        word
        for word in words
        if word.lower() not in TOKEN_HONORIFICS and len(word) > 1
    ]
    if not surnames:
        return 'T'
    return surnames[-1][0].upper()


def _token_local_date(value):
    if value is None:
        return timezone.localdate()
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            return timezone.localtime(value).date()
        return value.date()
    return value


@transaction.atomic
def generate_opd_token(doctor, scheduled_date=None):
    token_date = _token_local_date(scheduled_date)
    locked_doctor = DoctorProfile.objects.select_for_update().get(pk=doctor.pk)
    prefix = doctor_token_prefix(locked_doctor)
    sequence = (
        ConsultationSlot.objects.filter(
            doctor_id=locked_doctor.pk,
            slot_time__date=token_date,
        ).count()
        + 1
    )
    return f'{prefix}-{sequence:02d}'


class ImmutablePrescriptionQuerySet(models.QuerySet):
    """Block bulk mutation paths so issued prescriptions stay append-only."""

    def update(self, **kwargs):
        raise PermissionDenied('Issued prescriptions are immutable')

    def delete(self):
        raise PermissionDenied('Issued prescriptions are immutable')


class DigitalPrescriptionManager(
    models.Manager.from_queryset(ImmutablePrescriptionQuerySet)
):
    pass


PAID_PAYMENT_STATUSES = (
    'PAID',
    'SETTLED',
    'SIMULATED_PAID',
    'CONSULT_COMPLETED',
)


class ImmutablePaymentAuditQuerySet(models.QuerySet):
    """Prevent deletion once a payment has been captured."""

    def delete(self):
        if self.filter(
            models.Q(payment_status__in=PAID_PAYMENT_STATUSES)
            | models.Q(paid_at__isnull=False)
        ).exists():
            raise PermissionDenied('Paid payment audit logs cannot be deleted')
        return super().delete()


class ImmutablePaymentAuditManager(
    models.Manager.from_queryset(ImmutablePaymentAuditQuerySet)
):
    pass


class ConsultationSlot(models.Model):
    """A 15-minute clinic or audio consultation slot."""

    objects = ImmutablePaymentAuditManager()

    class BookingMode(models.TextChoices):
        SCHEDULED_AUDIO = 'SCHEDULED_AUDIO', 'Scheduled Audio'
        CLINIC_QR_WALKIN = 'CLINIC_QR_WALKIN', 'Clinic QR Walk-in'

    class ConsultationMode(models.TextChoices):
        IN_CLINIC = 'IN_CLINIC', 'In-Clinic Visit'
        TELE_CONSULT = 'TELE_CONSULT', 'Tele-Consult'

    class QueueStatus(models.TextChoices):
        WAITING = 'WAITING', 'Waiting'
        IN_CONSULT = 'IN_CONSULT', 'In Consult'
        COMPLETED = 'COMPLETED', 'Completed'
        NO_SHOW = 'NO_SHOW', 'No Show'

    class PaymentStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        UPI_VERIFICATION_PENDING = (
            'UPI_VERIFICATION_PENDING',
            'UPI Verification Pending',
        )
        PAID = 'PAID', 'Paid'
        CREATED = 'CREATED', 'Created'
        SIMULATED_PAID = 'SIMULATED_PAID', 'Simulated Paid'
        CONSULT_COMPLETED = 'CONSULT_COMPLETED', 'Consult Completed'
        SETTLED = 'SETTLED', 'Settled'
        REFUNDED = 'REFUNDED', 'Refunded'

    class PaymentMode(models.TextChoices):
        CASH = 'CASH', 'Cash'
        UPI = 'UPI', 'UPI'

    class RefundStatus(models.TextChoices):
        NONE = 'NONE', 'None'
        REQUESTED = 'REQUESTED', 'Refund Requested'
        REFUNDED = 'REFUNDED', 'Refunded'
        ESCALATED = 'ESCALATED', 'Escalated to Admin'
        REJECTED = 'REJECTED', 'Refund Rejected'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    token_number = models.CharField(
        max_length=16,
        blank=True,
        default='',
        db_index=True,
    )
    patient = models.ForeignKey(
        'patients.PatientProfile',
        on_delete=models.PROTECT,
        related_name='consultation_slots',
    )
    doctor = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.PROTECT,
        related_name='consultation_slots',
    )
    hospital = models.ForeignKey(
        'doctors.HospitalOrganization',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='consultations',
        db_index=True,
    )
    booking_mode = models.CharField(
        max_length=30,
        choices=BookingMode.choices,
        default=BookingMode.SCHEDULED_AUDIO,
    )
    consultation_mode = models.CharField(
        max_length=20,
        choices=ConsultationMode.choices,
        default=ConsultationMode.IN_CLINIC,
        db_index=True,
    )
    slot_time = models.DateTimeField()
    duration_mins = models.PositiveSmallIntegerField(default=15)
    queue_status = models.CharField(
        max_length=20,
        choices=QueueStatus.choices,
        default=QueueStatus.WAITING,
        db_index=True,
    )
    has_uploaded_report = models.BooleanField(default=False)
    payment_status = models.CharField(
        max_length=30,
        choices=PaymentStatus.choices,
        default=PaymentStatus.PENDING,
        db_index=True,
    )
    payment_mode = models.CharField(
        max_length=10,
        choices=PaymentMode.choices,
        default=PaymentMode.CASH,
        db_index=True,
    )
    fee_amount = models.PositiveIntegerField(default=300)
    utr_number = models.CharField(
        max_length=12,
        unique=True,
        null=True,
        blank=True,
    )
    payment_confirmed_at = models.DateTimeField(null=True, blank=True)
    payment_confirmed_by = models.CharField(
        max_length=254,
        blank=True,
        default='',
    )
    collected_by = models.CharField(
        max_length=254,
        blank=True,
        default='',
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    refund_status = models.CharField(
        max_length=20,
        choices=RefundStatus.choices,
        default=RefundStatus.NONE,
        db_index=True,
    )
    refund_reason = models.CharField(max_length=120, blank=True, default='')
    patient_refund_upi = models.CharField(max_length=120, blank=True, default='')
    refund_utr = models.CharField(
        max_length=12,
        unique=True,
        null=True,
        blank=True,
    )
    refund_requested_at = models.DateTimeField(null=True, blank=True)
    refund_settled_at = models.DateTimeField(null=True, blank=True)
    amount_inr = models.DecimalField(
        max_digits=8,
        decimal_places=2,
        default=300.00,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'consultations_consultation_slot'
        ordering = ['slot_time', 'created_at']

    def __str__(self):
        return f"{self.patient_id} with {self.doctor_id} @ {self.slot_time}"

    def save(self, *args, **kwargs):
        if not self.token_number:
            self.token_number = generate_opd_token(self.doctor, self.slot_time)
        if (
            self.payment_status in PAID_PAYMENT_STATUSES
            and self.paid_at is None
        ):
            self.paid_at = timezone.now()
            update_fields = kwargs.get('update_fields')
            if update_fields is not None and 'paid_at' not in update_fields:
                kwargs['update_fields'] = (*tuple(update_fields), 'paid_at')
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if (
            self.payment_status in PAID_PAYMENT_STATUSES
            or self.paid_at is not None
        ):
            raise PermissionDenied('Paid payment audit logs cannot be deleted')
        return super().delete(*args, **kwargs)


class MedicineCatalog(models.Model):
    """System-scoped medicine dictionary used by the Smart Rx autocomplete."""

    class DosageForm(models.TextChoices):
        TABLET = 'TABLET', 'Tablet'
        SYRUP = 'SYRUP', 'Syrup'
        SUSPENSION = 'SUSPENSION', 'Suspension'
        DROPS = 'DROPS', 'Drops'
        CAPSULE = 'CAPSULE', 'Capsule'
        INJECTION = 'INJECTION', 'Injection'
        OINTMENT = 'OINTMENT', 'Ointment'
        INHALER = 'INHALER', 'Inhaler'

    class MedicalSystem(models.TextChoices):
        ALLOPATHY = 'ALLOPATHY', 'Allopathy'
        AYURVEDA = 'AYURVEDA', 'Ayurveda'
        HOMEOPATHY = 'HOMEOPATHY', 'Homeopathy'
        DENTAL = 'DENTAL', 'Dental'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    brand_name = models.CharField(max_length=160, db_index=True)
    generic_salt = models.CharField(max_length=200)
    dosage_form = models.CharField(max_length=20, choices=DosageForm.choices)
    default_strength = models.CharField(max_length=80, blank=True, default='')
    default_dosage = models.CharField(max_length=120, blank=True, default='')
    default_duration = models.CharField(max_length=60, blank=True, default='')
    default_instructions = models.CharField(max_length=200, blank=True, default='')
    medical_system = models.CharField(
        max_length=20,
        choices=MedicalSystem.choices,
        db_index=True,
    )
    regulatory_authority = models.CharField(
        max_length=80,
        default='CDSCO India',
        db_index=True,
    )
    registration_code = models.CharField(max_length=100, blank=True, default='')
    is_registered = models.BooleanField(default=True, db_index=True)
    is_schedule_x = models.BooleanField(default=False)
    is_pediatric_friendly = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def strength(self):
        return self.default_strength

    @property
    def system(self):
        return self.medical_system

    class Meta:
        db_table = 'consultations_medicine_catalog'
        ordering = ['brand_name', 'default_strength']
        constraints = [
            models.UniqueConstraint(
                fields=['brand_name', 'default_strength', 'medical_system'],
                name='unique_medicine_per_system_strength',
            ),
        ]
        indexes = [
            models.Index(fields=['medical_system', 'brand_name']),
            models.Index(fields=['medical_system', 'generic_salt']),
            models.Index(fields=['medical_system', 'is_registered', 'is_active']),
        ]

    def __str__(self):
        strength = f' {self.default_strength}' if self.default_strength else ''
        return f'{self.brand_name}{strength} ({self.get_dosage_form_display()})'


class DoctorFavoriteMedicine(models.Model):
    """A doctor's one-tap prescription defaults for a catalog medicine."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    doctor = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.CASCADE,
        related_name='favorite_medicines',
    )
    medicine = models.ForeignKey(
        MedicineCatalog,
        on_delete=models.CASCADE,
        related_name='doctor_favorites',
    )
    default_frequency = models.CharField(max_length=40, blank=True, default='')
    default_timing = models.CharField(max_length=80, blank=True, default='')
    default_duration = models.CharField(max_length=40, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'consultations_doctor_favorite_medicine'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['doctor', 'medicine'],
                name='unique_favorite_medicine_per_doctor',
            ),
        ]

    def __str__(self):
        return f'{self.doctor_id} - {self.medicine.brand_name}'


class DigitalPrescription(models.Model):
    """Immutable, HMAC-signed digital prescription across medical systems."""

    class MedicalSystem(models.TextChoices):
        ALLOPATHY = 'ALLOPATHY', 'Allopathy'
        HOMEOPATHY = 'HOMEOPATHY', 'Homeopathy'
        AYURVEDA = 'AYURVEDA', 'Ayurveda'
        DENTAL = 'DENTAL', 'Dental'
        ORTHO = 'ORTHO', 'Orthopaedics'
        SURGEON = 'SURGEON', 'Surgery'

    class Status(models.TextChoices):
        SIGNED = 'SIGNED', 'Signed'
        VOIDED = 'VOIDED', 'Voided'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    rx_code = models.CharField(max_length=32, unique=True)
    consultation = models.ForeignKey(
        ConsultationSlot,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='prescriptions',
    )
    patient = models.ForeignKey(
        'patients.PatientProfile',
        on_delete=models.PROTECT,
        related_name='digital_prescriptions',
    )
    doctor = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.PROTECT,
        related_name='digital_prescriptions',
    )
    medical_system = models.CharField(
        max_length=20,
        choices=MedicalSystem.choices,
    )
    symptoms = models.JSONField(default=list, blank=True)
    medicines = models.JSONField(default=list, blank=True)
    advised_tests = models.JSONField(default=list, blank=True)
    clinical_notes = models.TextField(blank=True)
    patient_weight_kg = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.SIGNED,
        db_index=True,
    )
    void_reason = models.CharField(max_length=500, blank=True, default='')
    voided_at = models.DateTimeField(null=True, blank=True)
    superseded_by = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='supersedes',
    )
    hmac_signature = models.CharField(max_length=128)
    is_locked = models.BooleanField(default=True)
    issued_at = models.DateTimeField(default=timezone.now, editable=False)

    objects = DigitalPrescriptionManager()

    class Meta:
        db_table = 'consultations_digital_prescription'
        ordering = ['-issued_at']
        indexes = [
            models.Index(fields=['rx_code']),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionDenied('Issued prescriptions are immutable')
        if not self.rx_code or DigitalPrescription.objects.filter(rx_code=self.rx_code).exists():
            self.rx_code = generate_unique_rx_code()
        self.clinical_notes = sanitize_text(self.clinical_notes)
        self.symptoms = sanitize_value(self.symptoms)
        self.medicines = sanitize_value(self.medicines)
        self.advised_tests = sanitize_value(self.advised_tests)
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionDenied('Issued prescriptions are immutable')

    def mark_voided(self, reason: str, superseded_by=None):
        """Apply the only permitted mutation: an audited legal void marker."""
        if self.status != self.Status.SIGNED:
            raise PermissionDenied('Only a signed prescription can be voided')
        self.status = self.Status.VOIDED
        self.void_reason = sanitize_text(reason)
        self.voided_at = timezone.now()
        self.superseded_by = superseded_by
        models.Model.save(
            self,
            update_fields=[
                'status',
                'void_reason',
                'voided_at',
                'superseded_by',
            ],
        )

    def __str__(self):
        return f"{self.rx_code} — {self.patient_id}"


def generate_unique_rx_code():
    now = timezone.now()
    prefix = f'GRX-RX-{now.year}-'
    max_sequence = 0
    for code in DigitalPrescription.objects.filter(rx_code__startswith=prefix).values_list(
        'rx_code', flat=True
    ):
        suffix = code.rsplit('-', 1)[-1]
        if suffix.isdigit():
            max_sequence = max(max_sequence, int(suffix))
    candidate = f'{prefix}{max_sequence + 1:04d}'
    if DigitalPrescription.objects.filter(rx_code=candidate).exists():
        suffix = ''.join(secrets.choice('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') for _ in range(4))
        candidate = f'{prefix}{max_sequence + 1:04d}-{suffix}'
    return candidate


class EmergencyAccessSession(models.Model):
    """A tightly scoped, 15-minute emergency data unlock session."""

    class EmergencyReason(models.TextChoices):
        AMBULANCE_TRAUMA = 'AMBULANCE_TRAUMA', 'Ambulance / Trauma'
        ER_ADMISSION = 'ER_ADMISSION', 'ER Admission'
        UNCONSCIOUS_PATIENT = 'UNCONSCIOUS_PATIENT', 'Unconscious Patient'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    patient = models.ForeignKey(
        'patients.PatientProfile',
        on_delete=models.CASCADE,
        related_name='emergency_access_sessions',
    )
    emergency_token = models.CharField(max_length=64, db_index=True)
    responder_name = models.CharField(max_length=150)
    emergency_reason = models.CharField(
        max_length=30,
        choices=EmergencyReason.choices,
    )
    unlocked_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()

    class Meta:
        db_table = 'consultations_emergency_access_session'
        ordering = ['-unlocked_at']

    def save(self, *args, **kwargs):
        self.responder_name = sanitize_text(self.responder_name)
        if self._state.adding:
            base = self.unlocked_at or timezone.now()
            self.unlocked_at = base
            self.expires_at = base + timedelta(minutes=15)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"Emergency session {self.id} for {self.patient_id}"
