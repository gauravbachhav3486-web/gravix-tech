"""Public contract for doctor directory and credentialing operations."""

from __future__ import annotations

from django.db.models import Case, IntegerField, Q, When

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
    return (
        DoctorProfile.objects.annotate(
            upgrade_priority=Case(
                When(
                    Q(pending_qualification__gt='')
                    | Q(pending_council_reg_number__gt=''),
                    then=0,
                ),
                default=1,
                output_field=IntegerField(),
            )
        )
        .all()
        .order_by('upgrade_priority', 'verification_status', 'created_at')
    )


def review_doctor(
    doctor_id,
    verification_status: str | None = None,
    upgrade_action: str | None = None,
):
    doctor = get_doctor(doctor_id)
    if doctor is None:
        return None

    action = (upgrade_action or '').strip().upper()
    has_pending_upgrade = bool(
        (doctor.pending_qualification or '').strip()
        or (doctor.pending_council_reg_number or '').strip()
        or doctor.pending_qualification_doc
    )
    verified_status = REQUIRED_VERIFICATION_STATUS
    promote_upgrade = action == 'APPROVE' or (
        not action
        and verification_status == verified_status
        and has_pending_upgrade
    )
    reject_upgrade = action == 'REJECT' or (
        not action
        and verification_status == DoctorProfile.VerificationStatus.REJECTED
        and has_pending_upgrade
        and doctor.verification_status == verified_status
    )
    pending_doc = None

    if promote_upgrade:
        pending_qualification = (doctor.pending_qualification or '').strip()
        pending_reg = (doctor.pending_council_reg_number or '').strip()
        if pending_qualification:
            doctor.qualification = pending_qualification
        if pending_reg:
            doctor.council_reg_no = pending_reg
        doctor.verification_status = verified_status
        doctor.is_verified = True
        doctor.pending_qualification = ''
        doctor.pending_council_reg_number = ''
        pending_doc = doctor.pending_qualification_doc
        doctor.pending_qualification_doc = None
    elif reject_upgrade:
        doctor.pending_qualification = ''
        doctor.pending_council_reg_number = ''
        pending_doc = doctor.pending_qualification_doc
        doctor.pending_qualification_doc = None
    elif verification_status:
        doctor.verification_status = verification_status
        doctor.is_verified = verification_status == verified_status

    doctor.save()
    if pending_doc and pending_doc.name:
        try:
            pending_doc.delete(save=False)
        except OSError:
            pass
    return doctor
