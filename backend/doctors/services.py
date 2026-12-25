"""Public contract for doctor directory and credentialing operations."""

from __future__ import annotations

from django.db.models import Q

from .models import DoctorProfile


REQUIRED_VERIFICATION_STATUS = DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN
VERIFICATION_STATUSES = tuple(DoctorProfile.VerificationStatus.values)
MAX_CLINIC_ASSET_BYTES = 2 * 1024 * 1024
CATALOG_SYSTEM_MAP = {
    DoctorProfile.MedicalSystem.ALLOPATHY: 'ALLOPATHY',
    DoctorProfile.MedicalSystem.GENERAL: 'ALLOPATHY',
    DoctorProfile.MedicalSystem.AYURVEDA: 'AYURVEDA',
    DoctorProfile.MedicalSystem.HOMEOPATHY: 'HOMEOPATHY',
    DoctorProfile.MedicalSystem.DENTISTRY: 'DENTAL',
}

OFFICIAL_COUNCIL_REGISTRIES = {
    DoctorProfile.MedicalSystem.ALLOPATHY: (
        {
            'name': 'NMC Indian Medical Register',
            'url': (
                'https://www.nmc.org.in/information-desk/indian-medical-register/'
            ),
        },
        {
            'name': 'Maharashtra Medical Council',
            'url': 'https://www.maharashtramedicalcouncil.org/',
        },
    ),
    DoctorProfile.MedicalSystem.AYURVEDA: (
        {
            'name': 'National Commission for Indian System of Medicine (NCISM)',
            'url': 'https://ncismindia.org/',
        },
    ),
    DoctorProfile.MedicalSystem.UNANI: (
        {
            'name': 'National Commission for Indian System of Medicine (NCISM)',
            'url': 'https://ncismindia.org/',
        },
    ),
    DoctorProfile.MedicalSystem.SIDDHA: (
        {
            'name': 'National Commission for Indian System of Medicine (NCISM)',
            'url': 'https://ncismindia.org/',
        },
    ),
    DoctorProfile.MedicalSystem.HOMEOPATHY: (
        {
            'name': 'National Commission for Homoeopathy (NCH)',
            'url': 'https://www.nch.org.in/',
        },
    ),
    DoctorProfile.MedicalSystem.DENTISTRY: (
        {
            'name': 'Dental Council of India (DCI)',
            'url': 'https://dciindia.gov.in/',
        },
    ),
}


def official_registry_links(doctor: DoctorProfile) -> list[dict[str, str]]:
    return [
        dict(link)
        for link in OFFICIAL_COUNCIL_REGISTRIES.get(doctor.medical_system, ())
    ]



def catalog_system_for_doctor(doctor: DoctorProfile) -> str | None:
    return CATALOG_SYSTEM_MAP.get(doctor.medical_system)


def validate_clinic_asset_upload(uploaded_file, label: str = 'Signature'):
    from reports_ai.services import (
        UploadValidationError,
        validate_and_sanitize_upload,
    )

    sanitized = validate_and_sanitize_upload(uploaded_file)
    if sanitized.mime_type == 'application/pdf':
        raise UploadValidationError(f'{label} must be a JPEG or PNG image')
    if sanitized.size > MAX_CLINIC_ASSET_BYTES:
        raise UploadValidationError(f'{label} must be 2 MB or smaller')
    return sanitized


def list_doctors(
    *,
    medical_system: str | None = None,
    specialty: str | None = None,
    search: str | None = None,
):
    queryset = DoctorProfile.objects.filter(is_active=True)
    if medical_system:
        queryset = queryset.filter(medical_system__iexact=medical_system.strip().upper())
    if specialty:
        queryset = queryset.filter(specialty__icontains=specialty.strip())
    if search:
        term = search.strip()
        if term:
            queryset = queryset.filter(
                Q(full_name__icontains=term)
                | Q(specialty__icontains=term)
                | Q(medical_system__icontains=term)
                | Q(clinic_city__icontains=term)
            )
    return queryset


def get_doctor(doctor_id):
    return DoctorProfile.objects.filter(pk=doctor_id).first()


def list_credentialing_queue():
    return DoctorProfile.objects.all().order_by('verification_status', 'created_at')


def review_doctor(doctor_id, verification_status: str):
    doctor = get_doctor(doctor_id)
    if doctor is None:
        return None
    doctor.verification_status = verification_status
    doctor.save(update_fields=['verification_status'])
    return doctor
