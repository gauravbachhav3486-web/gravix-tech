import uuid

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Custom User model reserved for Phase 6 JWT authentication."""

    ROLE_CHOICES = [
        ('patient', 'Patient'),
        ('doctor', 'Doctor'),
        ('super_admin', 'Super Admin'),
    ]
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='patient')
    phone_number = models.CharField(max_length=15, blank=True)
    is_verified = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    groups = models.ManyToManyField(
        'auth.Group',
        related_name='gravix_user_set',
        blank=True,
    )
    user_permissions = models.ManyToManyField(
        'auth.Permission',
        related_name='gravix_user_permissions_set',
        blank=True,
    )

    class Meta:
        db_table = 'auth_user'

    def __str__(self):
        return f"{self.username} ({self.role})"


class PatientProfile(models.Model):
    """Patient-owned synthetic health profile used by the zero-login demo."""

    class RelationshipLabel(models.TextChoices):
        SELF = 'SELF', 'Self'
        MOTHER = 'MOTHER', 'Mother'
        FATHER = 'FATHER', 'Father'
        CHILD = 'CHILD', 'Child'
        SPOUSE = 'SPOUSE', 'Spouse'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    full_name = models.CharField(max_length=150)
    email = models.EmailField(unique=True)
    phone = models.CharField(max_length=20, blank=True)
    blood_group = models.CharField(max_length=10, blank=True)
    critical_allergies = models.TextField(blank=True)
    emergency_contact_name = models.CharField(max_length=150, blank=True)
    emergency_contact_phone = models.CharField(max_length=20, blank=True)
    emergency_token = models.CharField(max_length=64, unique=True, default=uuid.uuid4)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    guardian = models.ForeignKey(
        'self',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='dependents',
    )
    relationship_label = models.CharField(
        max_length=20,
        choices=RelationshipLabel.choices,
        default=RelationshipLabel.SELF,
    )
    age = models.IntegerField(null=True, blank=True)
    gender = models.CharField(max_length=10, blank=True, default='')

    class Meta:
        db_table = 'patients_patient_profile'
        ordering = ['created_at', 'full_name']

    def __str__(self):
        return f"{self.full_name} <{self.email}>"


class ConsentGrant(models.Model):
    """Granular, revocable DPDP consent for one patient -> one doctor."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    patient = models.ForeignKey(
        PatientProfile,
        on_delete=models.CASCADE,
        related_name='consent_grants',
    )
    doctor = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.CASCADE,
        related_name='consent_grants',
    )
    is_active = models.BooleanField(default=True, db_index=True)
    granted_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'patients_consent_grant'
        ordering = ['-granted_at']
        constraints = [
            models.UniqueConstraint(
                fields=['patient', 'doctor'],
                condition=models.Q(is_active=True),
                name='unique_active_consent_pair',
            ),
        ]

    def __str__(self):
        state = 'active' if self.is_active else 'revoked'
        return f"Consent {self.patient_id} -> {self.doctor_id} ({state})"
