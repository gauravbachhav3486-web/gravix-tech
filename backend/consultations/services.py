"""Cryptographic Rx signing, payment state machine, and emergency access gate."""

from __future__ import annotations

import hashlib
import hmac
import json
from datetime import timedelta
from io import BytesIO
from urllib import error, parse, request

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from doctors.models import ClinicWorkspace
from doctors.services import catalog_system_for_doctor
from patients.services import get_patient_by_emergency_token
from super_admin.services import record_audit_log

from accounts.models import Notification
from accounts.notifications import create_notification

from .models import (
    ConsultationSlot,
    DigitalPrescription,
    EmergencyAccessSession,
    MedicineCatalog,
)


EMERGENCY_SESSION_MINUTES = 15
REFUND_ESCALATION_HOURS = 48
TERMINAL_QUEUE_STATUSES = {
    ConsultationSlot.QueueStatus.COMPLETED,
    ConsultationSlot.QueueStatus.NO_SHOW,
}


class InvalidConsultationTransition(ValueError):
    """Raised when a doctor tries an illegal queue-status transition."""


class EmergencyAccessError(ValueError):
    """Raised when the emergency responder gate input is invalid."""


class MissingEmergencyPatient(LookupError):
    """Raised when no active patient matches the scanned emergency token."""


def _canonical_rx_payload(rx: DigitalPrescription) -> str:
    payload = {
        'rx_code': rx.rx_code,
        'patient_id': str(rx.patient_id),
        'doctor_id': str(rx.doctor_id),
        'medicines': rx.medicines,
        'issued_at': rx.issued_at.isoformat(),
    }
    if rx.patient_weight_kg is not None:
        payload['patient_weight_kg'] = str(rx.patient_weight_kg)
    return json.dumps(
        payload,
        sort_keys=True,
        separators=(',', ':'),
        default=str,
    )


def compute_rx_hmac(rx: DigitalPrescription) -> str:
    """Deterministic HMAC-SHA256 over the canonical prescription payload."""
    if rx.issued_at is None:
        rx.issued_at = timezone.now()
    payload = _canonical_rx_payload(rx)
    return hmac.new(
        settings.SECRET_KEY.encode('utf-8'),
        payload.encode('utf-8'),
        hashlib.sha256,
    ).hexdigest()


def verify_rx_integrity(rx: DigitalPrescription | None) -> bool:
    """Return True only when the stored signature matches the stored data."""
    if rx is None or not rx.hmac_signature or rx.issued_at is None:
        return False
    try:
        expected = compute_rx_hmac(rx)
    except Exception:
        return False
    return hmac.compare_digest(expected, rx.hmac_signature)


def search_medicines(
    *,
    doctor,
    query: str,
    mode: str = 'IN_CLINIC',
    limit: int = 12,
):
    """Return only the authenticated doctor's legally allowed catalog slice."""
    system = catalog_system_for_doctor(doctor)
    if system is None:
        return MedicineCatalog.objects.none()
    term = (query or '').strip()
    if not term:
        return MedicineCatalog.objects.none()
    queryset = MedicineCatalog.objects.filter(
        medical_system=system,
        is_active=True,
        is_registered=True,
    )
    queryset = queryset.filter(
        Q(brand_name__icontains=term)
        | Q(generic_salt__icontains=term)
        | Q(default_strength__icontains=term)
        | Q(registration_code__icontains=term)
    )
    return queryset.order_by('brand_name', 'default_strength')[:limit]


def _international_catalog_item(
    *,
    name: str,
    salt: str,
    dosage_form: str,
    strength: str,
    code: str,
    source: str,
):
    form_map = {
        'TABLET': 'TABLET',
        'TABLETS': 'TABLET',
        'SYRUP': 'SYRUP',
        'SUSPENSION': 'SUSPENSION',
        'ORAL SUSPENSION': 'SUSPENSION',
        'DROPS': 'DROPS',
        'CAPSULE': 'CAPSULE',
        'CAPSULES': 'CAPSULE',
        'INJECTION': 'INJECTION',
        'INJECTABLE': 'INJECTION',
        'OINTMENT': 'OINTMENT',
        'TOPICAL': 'OINTMENT',
        'INHALER': 'INHALER',
    }
    form = form_map.get((dosage_form or '').strip().upper(), 'TABLET')
    return {
        'id': f'{source}:{code or hashlib.sha256(name.encode("utf-8")).hexdigest()[:12]}',
        'brand_name': name,
        'generic_salt': salt or name,
        'dosage_form': form,
        'dosage_form_label': MedicineCatalog.DosageForm(form).label,
        'default_strength': strength or '',
        'strength': strength or '',
        'default_dosage': '',
        'default_duration': '',
        'default_instructions': '',
        'medical_system': 'ALLOPATHY',
        'system': 'ALLOPATHY',
        'medical_system_label': 'Allopathy',
        'regulatory_authority': 'US FDA / RxNorm',
        'registration_code': code or '',
        'is_registered': True,
        'is_schedule_x': False,
        'is_pediatric_friendly': False,
        'online_blocked': False,
        'warning': '',
    }


def fetch_rxnorm_medicines(query: str, limit: int = 6):
    term = (query or '').strip()
    if not term:
        return []
    url = 'https://rxnav.nlm.nih.gov/REST/approximateTerm.json?' + parse.urlencode(
        {'term': term, 'maxEntries': max(1, min(limit, 20))}
    )
    try:
        with request.urlopen(url, timeout=4) as response:
            payload = json.loads(response.read().decode('utf-8'))
    except (error.URLError, error.HTTPError, TimeoutError, ValueError):
        return []
    group = payload.get('approximateGroup') or {}
    candidates = group.get('candidate') or []
    if isinstance(candidates, dict):
        candidates = [candidates]
    items = []
    for candidate in candidates:
        name = str(candidate.get('name') or '').strip()
        if not name:
            continue
        rxcui = str(candidate.get('rxcui') or '').strip()
        items.append(
            _international_catalog_item(
                name=name,
                salt=name,
                dosage_form='TABLET',
                strength='',
                code=f'RxNorm:{rxcui}' if rxcui else '',
                source='rxnorm',
            )
        )
    return items


def fetch_openfda_medicines(query: str, limit: int = 6):
    term = (query or '').strip().replace('"', '')
    if not term:
        return []
    url = 'https://api.fda.gov/drug/ndc.json?' + parse.urlencode(
        {'search': f'brand_name:"{term}"', 'limit': max(1, min(limit, 20))}
    )
    try:
        with request.urlopen(url, timeout=4) as response:
            payload = json.loads(response.read().decode('utf-8'))
    except (error.URLError, error.HTTPError, TimeoutError, ValueError):
        return []
    items = []
    for record in payload.get('results') or []:
        name = str(record.get('brand_name') or '').strip()
        if not name:
            continue
        ndc = str(record.get('product_ndc') or '').strip()
        items.append(
            _international_catalog_item(
                name=name,
                salt=str(record.get('generic_name') or '').strip() or name,
                dosage_form=str(record.get('dosage_form') or ''),
                strength=str(record.get('strength') or '').strip(),
                code=f'NDC:{ndc}' if ndc else '',
                source='ndc',
            )
        )
    return items


def search_international_medicines(query: str, limit: int = 6):
    items = fetch_rxnorm_medicines(query, limit=limit)
    if not items:
        items = fetch_openfda_medicines(query, limit=limit)
    return [item for item in items if item['is_registered']][:limit]


def _pdf_escape(value: str) -> str:
    return (
        str(value)
        .replace('\\', '\\\\')
        .replace('(', '\\(')
        .replace(')', '\\)')
        .encode('latin-1', 'replace')
        .decode('latin-1')
    )


def _minimal_pdf_bytes(lines: list[str]) -> bytes:
    """Generate a standards-compliant PDF without any third-party dependency."""
    content_lines = [b'BT', b'/F1 11 Tf', b'72 760 Td', b'14 TL']
    for line in lines:
        content_lines.append(f'({_pdf_escape(line)}) Tj'.encode('latin-1'))
        content_lines.append(b'T*')
    content_lines.append(b'ET')
    stream = b'\n'.join(content_lines)

    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        (
            b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] '
            b'/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>'
        ),
        (
            b'<< /Length ' + str(len(stream)).encode('ascii') + b' >>\nstream\n'
            + stream + b'\nendstream'
        ),
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ]

    pdf = bytearray(b'%PDF-1.4\n')
    offsets = [0]
    for index, body in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf.extend(f'{index} 0 obj\n'.encode('ascii'))
        pdf.extend(body)
        pdf.extend(b'\nendobj\n')

    xref_offset = len(pdf)
    pdf.extend(f'xref\n0 {len(objects) + 1}\n'.encode('ascii'))
    pdf.extend(b'0000000000 65535 f \n')
    for offset in offsets[1:]:
        pdf.extend(f'{offset:010d} 00000 n \n'.encode('ascii'))
    pdf.extend(
        f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n'.encode('ascii')
    )
    pdf.extend(f'startxref\n{xref_offset}\n%%EOF\n'.encode('ascii'))
    return bytes(pdf)


def _prescription_lines(rx: DigitalPrescription) -> list[str]:
    medicines = rx.medicines if isinstance(rx.medicines, list) else []
    advised_tests = rx.advised_tests if isinstance(rx.advised_tests, list) else []
    symptoms = rx.symptoms if isinstance(rx.symptoms, list) else []
    workspace = ClinicWorkspace.objects.filter(doctor=rx.doctor).first()
    clinic_name = workspace.clinic_name if workspace else 'GRAVIX TECH Clinic'
    clinic_address = workspace.address if workspace else ''
    clinic_city = workspace.city if workspace else ''
    clinic_contact = ', '.join(
        part for part in [clinic_address, clinic_city] if part
    )
    lines = [
        'GRAVIX TECH',
        clinic_name,
        clinic_contact or 'Clinic address not configured',
        f'Doctor: {rx.doctor.full_name}',
        f'Council Reg. No: {rx.doctor.council_reg_no}',
        f'Rx Code: {rx.rx_code}',
        f'Status: {rx.get_status_display()}',
        f'Patient: {rx.patient.full_name} ({rx.patient_id})',
        f'Medical System: {rx.get_medical_system_display()}',
        f'Issued At: {rx.issued_at.isoformat()}',
    ]
    if rx.patient_weight_kg is not None:
        lines.append(f'Patient Weight: {rx.patient_weight_kg} kg')
    lines.extend(
        [
            '',
            'Symptoms: '
            + (', '.join(str(item) for item in symptoms) or 'None recorded'),
            '',
            'Medicines:',
        ]
    )
    if medicines:
        for index, medicine in enumerate(medicines, start=1):
            if isinstance(medicine, dict):
                parts = [
                    f"{key}: {value}"
                    for key, value in medicine.items()
                    if value
                ]
                lines.append(f'{index}. ' + ' | '.join(parts))
            else:
                lines.append(f'{index}. {medicine}')
    else:
        lines.append('None recorded')

    lines.extend(
        [
            '',
            'Advised Tests: '
            + (', '.join(str(item) for item in advised_tests) or 'None'),
        ]
    )
    if rx.clinical_notes:
        lines.extend(['', 'Clinical Notes:', rx.clinical_notes])
    if rx.status == DigitalPrescription.Status.VOIDED:
        lines.extend(
            [
                '',
                '*** THIS PRESCRIPTION IS VOIDED ***',
                f'Void reason: {rx.void_reason}',
            ]
        )
    lines.extend(
        [
            '',
            f'HMAC-SHA256: {rx.hmac_signature}',
            'Verify authenticity at GET /api/consultations/verify-rx/'
            f'{rx.rx_code}/',
            'Synthetic demonstration record. Not a real medical prescription.',
        ]
    )
    return lines


def _pdf_safe_text(value) -> str:
    return str(value or '').encode('latin-1', 'replace').decode('latin-1')


def _pdf_wrap_text(
    text: str,
    font_name: str,
    font_size: float,
    max_width: float,
) -> list[str]:
    from reportlab.pdfbase.pdfmetrics import stringWidth

    words = _pdf_safe_text(text).split()
    if not words:
        return ['']
    lines: list[str] = []
    current = ''
    for word in words:
        candidate = f'{current} {word}'.strip()
        if not current or stringWidth(candidate, font_name, font_size) <= max_width:
            current = candidate
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def _draw_pdf_qr(pdf, value: str, x: float, y: float, size: float) -> None:
    from reportlab.graphics import renderPDF
    from reportlab.graphics.barcode.qr import QrCodeWidget
    from reportlab.graphics.shapes import Drawing

    widget = QrCodeWidget(value)
    bounds = widget.getBounds()
    source_width = max(bounds[2] - bounds[0], 1)
    source_height = max(bounds[3] - bounds[1], 1)
    drawing = Drawing(
        size,
        size,
        transform=[
            size / source_width,
            0,
            0,
            size / source_height,
            0,
            0,
        ],
    )
    drawing.add(widget)
    renderPDF.draw(drawing, pdf, x, y)


def _draw_pdf_asset(
    pdf,
    field_file,
    x: float,
    y: float,
    max_width: float,
    max_height: float,
) -> None:
    if not field_file or not getattr(field_file, 'name', ''):
        return
    from reportlab.lib.utils import ImageReader

    try:
        field_file.open('rb')
        try:
            data = field_file.read()
        finally:
            field_file.close()
        if not data:
            return
        reader = ImageReader(BytesIO(data))
        image_width, image_height = reader.getSize()
        if not image_width or not image_height:
            return
        scale = min(max_width / image_width, max_height / image_height)
        pdf.drawImage(
            reader,
            x,
            y,
            width=image_width * scale,
            height=image_height * scale,
            mask='auto',
        )
    except Exception:
        return


def _draw_rx_pdf_footer(
    pdf,
    rx: DigitalPrescription,
    workspace: ClinicWorkspace | None,
    width: float,
    verify_url: str,
) -> None:
    from reportlab.lib.colors import HexColor

    footer_top = 126
    pdf.setStrokeColor(HexColor('#D7DEE8'))
    pdf.setLineWidth(0.6)
    pdf.line(42, footer_top, width - 42, footer_top)

    pdf.setFillColor(HexColor('#FFFFFF'))
    pdf.roundRect(40, 38, 64, 64, 3, fill=1, stroke=0)
    _draw_pdf_qr(pdf, verify_url, 43, 41, 58)
    pdf.setFillColor(HexColor('#5B6B7C'))
    pdf.setFont('Helvetica', 6.2)
    pdf.drawString(42, 31, 'Scan to verify')

    pdf.setFont('Helvetica', 5.6)
    hmac_y = 94
    for line in _pdf_wrap_text(
        f'HMAC-SHA256: {rx.hmac_signature}',
        'Helvetica',
        5.6,
        width - 355,
    )[:3]:
        pdf.drawString(120, hmac_y, line)
        hmac_y -= 7
    for line in _pdf_wrap_text(
        f'Public verification: {verify_url}',
        'Helvetica',
        5.6,
        width - 355,
    )[:2]:
        pdf.drawString(120, hmac_y, line)
        hmac_y -= 7
    if rx.status == DigitalPrescription.Status.VOIDED:
        pdf.setFillColor(HexColor('#B91C1C'))
        pdf.setFont('Helvetica-Bold', 7.2)
        pdf.drawString(
            120,
            hmac_y - 1,
            _pdf_safe_text(f'VOIDED: {rx.void_reason}')[:110],
        )

    if workspace is not None:
        _draw_pdf_asset(pdf, workspace.stamp_file, width - 108, 36, 58, 58)
        _draw_pdf_asset(pdf, workspace.signature_file, width - 222, 72, 96, 34)
        pdf.setStrokeColor(HexColor('#9AA8B6'))
        pdf.line(width - 226, 68, width - 122, 68)
        pdf.setFillColor(HexColor('#5B6B7C'))
        pdf.setFont('Helvetica', 6.2)
        pdf.drawRightString(width - 122, 56, 'Authorised Signatory')


def _draw_rx_pdf_header(
    pdf,
    rx: DigitalPrescription,
    workspace: ClinicWorkspace | None,
    width: float,
    height: float,
) -> float:
    from reportlab.lib.colors import HexColor

    theme = getattr(workspace, 'theme_color', '#0F766E') or '#0F766E'
    try:
        accent = HexColor(theme)
    except Exception:
        accent = HexColor('#0F766E')
    navy = HexColor('#142D4E')
    slate = HexColor('#5B6B7C')

    pdf.setFillColor(accent)
    pdf.rect(0, height - 6, width, 6, fill=1, stroke=0)

    y = height - 34
    pdf.setFillColor(accent)
    pdf.setFont('Helvetica-Bold', 8.2)
    pdf.drawString(42, y, 'GRAVIX TECH')

    y -= 22
    pdf.setFillColor(navy)
    pdf.setFont('Helvetica-Bold', 17)
    clinic_name = getattr(workspace, 'clinic_name', '') or 'GRAVIX TECH Clinic'
    for line in _pdf_wrap_text(clinic_name, 'Helvetica-Bold', 17, width - 310)[:2]:
        pdf.drawString(42, y, line)
        y -= 20

    pdf.setFillColor(slate)
    pdf.setFont('Helvetica', 8.4)
    tagline = getattr(workspace, 'tagline', '') or ''
    if tagline:
        for line in _pdf_wrap_text(tagline, 'Helvetica', 8.4, width - 310)[:2]:
            pdf.drawString(42, y, line)
            y -= 11
    contact_parts = []
    if workspace is not None:
        contact_parts = [workspace.address]
        if (
            workspace.city
            and workspace.city.lower() not in (workspace.address or '').lower()
        ):
            contact_parts.append(workspace.city)
        if workspace.opd_timings:
            contact_parts.append(workspace.opd_timings)
    contact = ', '.join(part for part in contact_parts if part)
    if contact:
        for line in _pdf_wrap_text(contact, 'Helvetica', 8, width - 310)[:2]:
            pdf.drawString(42, y, line)
            y -= 10

    right_y = height - 58
    pdf.setFillColor(navy)
    pdf.setFont('Helvetica-Bold', 10)
    pdf.drawRightString(width - 42, right_y, _pdf_safe_text(rx.doctor.full_name))
    right_y -= 13
    pdf.setFillColor(slate)
    pdf.setFont('Helvetica', 7.8)
    pdf.drawRightString(
        width - 42,
        right_y,
        _pdf_safe_text(f'Council Reg. No: {rx.doctor.council_reg_no}'),
    )
    right_y -= 11
    pdf.drawRightString(
        width - 42,
        right_y,
        _pdf_safe_text(rx.doctor.specialty or rx.get_medical_system_display()),
    )
    right_y -= 11
    pdf.drawRightString(width - 42, right_y, _pdf_safe_text(rx.doctor.email))

    divider_y = min(y, right_y) - 10
    pdf.setStrokeColor(HexColor('#D7DEE8'))
    pdf.setLineWidth(0.8)
    pdf.line(42, divider_y, width - 42, divider_y)
    return divider_y - 16


def generate_rx_pdf_bytes(rx: DigitalPrescription) -> bytes:
    """Render a branded prescription PDF with QR, signature, and stamp."""
    lines = _prescription_lines(rx)
    try:
        from reportlab.lib.colors import HexColor
        from reportlab.lib.pagesizes import A4
        from reportlab.pdfgen import canvas
    except ImportError:
        return _minimal_pdf_bytes(lines)

    try:
        workspace = ClinicWorkspace.objects.filter(doctor=rx.doctor).first()
        buffer = BytesIO()
        pdf = canvas.Canvas(buffer, pagesize=A4)
        width, height = A4
        verify_url = (
            f'{settings.FRONTEND_URL.rstrip("/")}/verify-rx/{rx.rx_code}/'
        )
        navy = HexColor('#142D4E')
        slate = HexColor('#5B6B7C')
        body_text = HexColor('#26364A')
        theme = getattr(workspace, 'theme_color', '#0F766E') or '#0F766E'
        try:
            accent = HexColor(theme)
        except Exception:
            accent = HexColor('#0F766E')

        full_letterhead = (
            workspace is None
            or workspace.print_mode
            == ClinicWorkspace.PrintMode.FULL_DIGITAL_LETTERHEAD
        )
        y = (
            _draw_rx_pdf_header(pdf, rx, workspace, width, height)
            if full_letterhead
            else height - 108
        )

        def new_page() -> None:
            nonlocal y
            _draw_rx_pdf_footer(pdf, rx, workspace, width, verify_url)
            pdf.showPage()
            y = height - 42
            pdf.setFillColor(slate)
            pdf.setFont('Helvetica', 7.2)
            pdf.drawString(
                42,
                y,
                _pdf_safe_text(
                    f'{rx.rx_code} | {rx.doctor.full_name} | continued'
                ),
            )
            y -= 20

        def ensure_space(amount: float) -> None:
            nonlocal y
            if y - amount < 142:
                new_page()

        def section(title: str) -> None:
            nonlocal y
            ensure_space(30)
            pdf.setFillColor(accent)
            pdf.setFont('Helvetica-Bold', 8)
            pdf.drawString(42, y, title.upper())
            y -= 5
            pdf.setStrokeColor(HexColor('#D7DEE8'))
            pdf.setLineWidth(0.5)
            pdf.line(42, y, width - 42, y)
            y -= 13

        def text_block(
            value: str,
            *,
            font_size: float = 9.2,
            leading: float = 12,
            color=None,
            font_name: str = 'Helvetica',
        ) -> None:
            nonlocal y
            for line in _pdf_wrap_text(
                value,
                font_name,
                font_size,
                width - 84,
            ):
                ensure_space(leading + 2)
                pdf.setFillColor(color or body_text)
                pdf.setFont(font_name, font_size)
                pdf.drawString(42, y, line)
                y -= leading

        strip_height = 28
        ensure_space(strip_height + 14)
        pdf.setFillColor(HexColor('#F3F6FA'))
        pdf.roundRect(42, y - strip_height, width - 84, strip_height, 5, fill=1, stroke=0)
        pdf.setFillColor(navy)
        pdf.setFont('Helvetica-Bold', 9.2)
        pdf.drawString(
            52,
            y - 12,
            _pdf_safe_text(f'Patient: {rx.patient.full_name}'),
        )
        pdf.setFillColor(slate)
        pdf.setFont('Helvetica', 7.4)
        pdf.drawString(52, y - 23, _pdf_safe_text(f'Patient ID: {rx.patient_id}'))
        pdf.setFillColor(navy)
        pdf.setFont('Helvetica-Bold', 9.2)
        pdf.drawRightString(
            width - 52,
            y - 12,
            _pdf_safe_text(f'Rx Code: {rx.rx_code}'),
        )
        pdf.setFillColor(slate)
        pdf.setFont('Helvetica', 7.4)
        issued_label = timezone.localtime(rx.issued_at).strftime(
            '%d %b %Y, %I:%M %p'
        )
        pdf.drawRightString(
            width - 52,
            y - 23,
            _pdf_safe_text(f'Issued: {issued_label}'),
        )
        y -= strip_height + 18

        symptoms = rx.symptoms if isinstance(rx.symptoms, list) else []
        section('Symptoms')
        text_block(', '.join(_pdf_safe_text(item) for item in symptoms) or 'None recorded')
        y -= 10

        section('Medicines')
        medicines = rx.medicines if isinstance(rx.medicines, list) else []
        if not medicines:
            text_block('None recorded')
        for index, medicine in enumerate(medicines, start=1):
            if isinstance(medicine, dict):
                name = (
                    medicine.get('brand_name')
                    or medicine.get('name')
                    or medicine.get('medicine')
                    or 'Medicine'
                )
                strength = medicine.get('strength') or medicine.get('default_strength')
                heading = f'{index}. {name}'
                if strength:
                    heading += f' {strength}'
                ensure_space(26)
                pdf.setFillColor(navy)
                heading_lines = _pdf_wrap_text(
                    heading,
                    'Helvetica-Bold',
                    9.6,
                    width - 120,
                )
                pdf.setFont('Helvetica-Bold', 9.6)
                for line in heading_lines[:2]:
                    pdf.drawString(42, y, line)
                    y -= 12
                if medicine.get('is_schedule_x'):
                    pdf.setFillColor(HexColor('#B91C1C'))
                    pdf.setFont('Helvetica-Bold', 7)
                    pdf.drawRightString(width - 42, y + 12, 'SCHEDULE X')
                details = []
                if medicine.get('generic_salt'):
                    details.append(f"Salt: {medicine['generic_salt']}")
                if medicine.get('dosage'):
                    details.append(f"Dose: {medicine['dosage']}")
                if medicine.get('timing'):
                    details.append(f"Timing: {medicine['timing']}")
                if medicine.get('days'):
                    details.append(f"Duration: {medicine['days']} days")
                if medicine.get('pediatric_dose'):
                    details.append(f"Pediatric dose: {medicine['pediatric_dose']}")
                if details:
                    text_block(
                        ' | '.join(_pdf_safe_text(item) for item in details),
                        font_size=8.2,
                        leading=10.5,
                        color=slate,
                    )
                if medicine.get('patient_instructions'):
                    text_block(
                        _pdf_safe_text(
                            f"Instructions: {medicine['patient_instructions']}"
                        ),
                        font_size=8.2,
                        leading=10.5,
                        color=slate,
                    )
                y -= 4
            else:
                text_block(f'{index}. {_pdf_safe_text(medicine)}')
            ensure_space(14)
        y -= 6

        section('Advised Tests')
        advised_tests = (
            rx.advised_tests if isinstance(rx.advised_tests, list) else []
        )
        test_names = []
        for item in advised_tests:
            if isinstance(item, dict):
                test_names.append(str(item.get('test_name') or ''))
            else:
                test_names.append(str(item))
        text_block(
            ', '.join(name for name in test_names if name) or 'None recorded'
        )

        if rx.clinical_notes:
            y -= 10
            section('Clinical Notes')
            text_block(rx.clinical_notes)

        if rx.patient_weight_kg is not None:
            y -= 10
            section('Patient Weight')
            text_block(f'{rx.patient_weight_kg} kg')

        if rx.status == DigitalPrescription.Status.VOIDED:
            y -= 10
            section('Void Status')
            text_block(
                f'This prescription is voided. Reason: {rx.void_reason}',
                color=HexColor('#B91C1C'),
            )

        _draw_rx_pdf_footer(pdf, rx, workspace, width, verify_url)
        pdf.save()
        data = buffer.getvalue()
        if data.startswith(b'%PDF-1.3'):
            data = b'%PDF-1.4' + data[8:]
        return data
    except Exception:
        return _minimal_pdf_bytes(lines)


def _next_rx_code(now=None) -> str:
    now = now or timezone.now()
    prefix = f'GRX-RX-{now.year}-'
    max_sequence = 0
    for code in DigitalPrescription.objects.filter(rx_code__startswith=prefix).values_list(
        'rx_code', flat=True
    ):
        suffix = code.rsplit('-', 1)[-1]
        if suffix.isdigit():
            max_sequence = max(max_sequence, int(suffix))
    return f'{prefix}{max_sequence + 1:04d}'


def _clean_medicines(medicines):
    cleaned = []
    for item in medicines or []:
        if isinstance(item, dict):
            name = str(item.get('name') or item.get('medicine') or '').strip()
        else:
            name = str(item).strip()
        if name:
            cleaned.append(item)
    return cleaned


@transaction.atomic
def issue_prescription(
    *,
    patient,
    doctor,
    medical_system: str,
    symptoms: list | None = None,
    medicines: list | None = None,
    advised_tests: list | None = None,
    clinical_notes: str = '',
    patient_weight_kg=None,
    consultation: ConsultationSlot | None = None,
    actor_id=None,
) -> DigitalPrescription:
    """Create an immutable, signed prescription and fan out advised lab tests."""
    from reports_ai.services import create_advised_test

    now = timezone.now()
    rx = DigitalPrescription(
        rx_code=_next_rx_code(now),
        consultation=consultation,
        patient=patient,
        doctor=doctor,
        medical_system=medical_system,
        symptoms=list(symptoms or []),
        medicines=_clean_medicines(medicines),
        advised_tests=list(advised_tests or []),
        clinical_notes=(clinical_notes or '').strip(),
        patient_weight_kg=patient_weight_kg,
        issued_at=now,
    )
    rx.hmac_signature = compute_rx_hmac(rx)
    rx.save()

    if (
        consultation is not None
        and consultation.queue_status not in TERMINAL_QUEUE_STATUSES
    ):
        advance_consultation_state(
            consultation,
            ConsultationSlot.QueueStatus.COMPLETED,
            actor_id=actor_id,
            actor_role='DOCTOR',
        )

    for advised_test in rx.advised_tests:
        test_name = (
            advised_test.get('test_name')
            if isinstance(advised_test, dict)
            else str(advised_test)
        )
        test_name = (test_name or '').strip()
        if test_name:
            create_advised_test(
                patient,
                doctor,
                test_name,
                actor_id=actor_id or doctor.email,
            )

    record_audit_log(
        actor_id or doctor.email,
        'DOCTOR',
        'PRESCRIPTION_ISSUED',
        'DigitalPrescription',
        {
            'prescription_id': str(rx.id),
            'rx_code': rx.rx_code,
            'patient_id': str(patient.id),
            'doctor_id': str(doctor.id),
            'medical_system': rx.medical_system,
            'medicine_count': len(rx.medicines),
            'advised_test_count': len(rx.advised_tests),
            'has_consultation': consultation is not None,
            'patient_weight_kg': str(rx.patient_weight_kg)
            if rx.patient_weight_kg is not None
            else None,
        },
    )
    return rx


@transaction.atomic
def mark_prescription_voided(
    rx: DigitalPrescription,
    reason: str,
    *,
    superseded_by: DigitalPrescription | None = None,
    actor_id=None,
) -> DigitalPrescription:
    reason = (reason or '').strip()
    if len(reason) < 3:
        raise ValueError('A clear void reason is required')
    if rx.status != DigitalPrescription.Status.SIGNED:
        raise ValueError('Only a signed prescription can be voided')
    rx.mark_voided(reason, superseded_by=superseded_by)
    record_audit_log(
        actor_id or rx.doctor.email,
        'DOCTOR',
        'PRESCRIPTION_VOIDED',
        'DigitalPrescription',
        {
            'prescription_id': str(rx.id),
            'rx_code': rx.rx_code,
            'patient_id': str(rx.patient_id),
            'doctor_id': str(rx.doctor_id),
            'void_reason': rx.void_reason,
            'superseded_by': str(superseded_by.id) if superseded_by else None,
        },
    )
    return rx


@transaction.atomic
def escalate_stale_refunds(queryset=None) -> int:
    """Escalate refunds that have remained unactioned beyond the 48-hour window."""
    base = queryset if queryset is not None else ConsultationSlot.objects.all()
    cutoff = timezone.now() - timedelta(hours=REFUND_ESCALATION_HOURS)
    stale_refunds = list(
        base.filter(
            refund_status=ConsultationSlot.RefundStatus.REQUESTED,
            refund_requested_at__isnull=False,
            refund_requested_at__lte=cutoff,
        )
    )
    for slot in stale_refunds:
        slot.refund_status = ConsultationSlot.RefundStatus.ESCALATED
        slot.save(update_fields=['refund_status'])
        record_audit_log(
            'system-refund-escalation',
            'SYSTEM',
            'REFUND_ESCALATED',
            'ConsultationSlot',
            {
                'slot_id': str(slot.id),
                'doctor_id': str(slot.doctor_id),
                'patient_id': str(slot.patient_id),
                'fee_amount': slot.fee_amount,
                'refund_requested_at': slot.refund_requested_at.isoformat(),
            },
        )
    return len(stale_refunds)


def _notify_consultation_completed(slot: ConsultationSlot) -> None:
    if Notification.objects.filter(
        role='PATIENT',
        event_type='CONSULTATION_COMPLETED',
        recipient_profile_id=slot.patient_id,
    ).exists():
        return
    create_notification(
        role='PATIENT',
        event_type='CONSULTATION_COMPLETED',
        params={'doctor_name': slot.doctor.full_name},
        recipient_email=slot.patient.email,
        recipient_profile_id=slot.patient.id,
    )


@transaction.atomic
def advance_consultation_state(
    slot: ConsultationSlot,
    new_status: str,
    *,
    actor_id=None,
    actor_role: str = 'DOCTOR',
) -> ConsultationSlot:
    """Apply legal queue/payment transitions and audit the change."""
    if new_status not in ConsultationSlot.QueueStatus.values:
        raise InvalidConsultationTransition('Unknown queue status')

    current_status = slot.queue_status
    if current_status in TERMINAL_QUEUE_STATUSES and new_status != current_status:
        raise InvalidConsultationTransition(
            'Terminal consultations cannot be moved back to another state'
        )

    if new_status == current_status:
        return slot

    payment_status = slot.payment_status
    if new_status == ConsultationSlot.QueueStatus.COMPLETED:
        payment_status = ConsultationSlot.PaymentStatus.SETTLED
    elif new_status == ConsultationSlot.QueueStatus.NO_SHOW:
        payment_status = ConsultationSlot.PaymentStatus.REFUNDED

    slot.queue_status = new_status
    slot.payment_status = payment_status
    slot.save(update_fields=['queue_status', 'payment_status'])

    record_audit_log(
        actor_id or slot.doctor.email,
        actor_role,
        'CONSULTATION_STATUS_ADVANCED',
        'ConsultationSlot',
        {
            'slot_id': str(slot.id),
            'from_status': current_status,
            'to_status': new_status,
            'payment_status': payment_status,
        },
    )
    if new_status == ConsultationSlot.QueueStatus.COMPLETED:
        _notify_consultation_completed(slot)
    return slot


def _validate_emergency_reason(reason: str) -> str:
    normalized = (reason or '').strip().upper()
    if normalized not in EmergencyAccessSession.EmergencyReason.values:
        raise EmergencyAccessError(
            'emergency_reason must be one of: '
            + ', '.join(EmergencyAccessSession.EmergencyReason.values)
        )
    return normalized


@transaction.atomic
def unlock_emergency_profile(
    token: str,
    responder_name: str,
    reason: str,
    *,
    actor_id=None,
) -> EmergencyAccessSession:
    """Create a 15-minute emergency session for a scanned patient token."""
    token = (token or '').strip()
    responder_name = (responder_name or '').strip()
    if not token:
        raise MissingEmergencyPatient('Unknown emergency token')
    if not responder_name:
        raise EmergencyAccessError('responder_name is required')
    normalized_reason = _validate_emergency_reason(reason)

    patient = get_patient_by_emergency_token(token)
    if patient is None:
        raise MissingEmergencyPatient('Unknown emergency token')

    unlocked_at = timezone.now()
    session = EmergencyAccessSession(
        patient=patient,
        emergency_token=token,
        responder_name=responder_name[:150],
        emergency_reason=normalized_reason,
        unlocked_at=unlocked_at,
        expires_at=unlocked_at + timedelta(minutes=EMERGENCY_SESSION_MINUTES),
    )
    session.save()

    record_audit_log(
        actor_id or responder_name,
        'EMERGENCY_RESPONDER',
        'EMERGENCY_PROFILE_UNLOCKED',
        'EmergencyAccessSession',
        {
            'session_id': str(session.id),
            'patient_id': str(patient.id),
            'reason': normalized_reason,
            'responder_name': responder_name[:150],
        },
    )
    return session


def emergency_session_payload(session: EmergencyAccessSession) -> dict:
    """Return ONLY the emergency-safe fields; never clinical records."""
    patient = session.patient
    return {
        'blood_group': patient.blood_group,
        'critical_allergies': patient.critical_allergies,
        'emergency_contact_name': patient.emergency_contact_name,
        'emergency_contact_phone': patient.emergency_contact_phone,
        'expires_at': session.expires_at.isoformat(),
    }


def emergency_session_is_expired(session: EmergencyAccessSession) -> bool:
    return timezone.now() >= session.expires_at
