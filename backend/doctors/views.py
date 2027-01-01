import hashlib
import json
import math
import mimetypes
import os
import re
import secrets
import urllib.error
import urllib.request
from datetime import time as datetime_time, timedelta
from difflib import SequenceMatcher
from urllib.parse import parse_qs, quote, quote_plus, unquote, unquote_plus, urlencode, urlparse
from uuid import UUID

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ObjectDoesNotExist
from django.core.files.base import ContentFile
from django.db import transaction
from django.db.models import Q, Sum
from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import PlatformUser
from accounts.notifications import create_notification
from accounts.services import normalize_indian_mobile
from consultations.models import (
    PAID_PAYMENT_STATUSES,
    ConsultationSlot,
    DigitalPrescription,
)
from GravixHealth.jwt_utils import generate_jwt_token
from GravixHealth.permissions import (
    HasActivePatientConsent,
    IsDoctorActor,
    IsSuperAdminActor,
)
from patients.services import get_consent_protected_timeline
from reports_ai.services import UploadValidationError
from super_admin.models import AuditLog
from super_admin.services import record_audit_log

from . import india_clinics_catalog as clinic_catalog
from .credentialing import (
    certificate_watermark_text,
    process_certificate_upload,
)
from .patient_directory import get_doctor_patient_records, get_doctor_patients
from .models import (
    ClinicStaff,
    ClinicWorkspace,
    DoctorProfile,
    HospitalAssociateMembership,
    HospitalOrganization,
    PublicClinicDirectory,
    StaffInvite,
)
from .serializers import (
    ClinicPublicSerializer,
    ClinicStaffSerializer,
    ClinicWorkspaceSerializer,
    ClinicWorkspaceUpdateSerializer,
    DeskTakeoverSerializer,
    DoctorProfileSerializer,
    DoctorProfileUpdateSerializer,
    DoctorSelfProfileSerializer,
    DoctorSubscriptionActivateSerializer,
    DoctorSubscriptionPlanSerializer,
    DoctorSubscriptionSerializer,
    HospitalCreateSerializer,
    HospitalInviteSerializer,
    HospitalMembershipSerializer,
    HospitalOrganizationSerializer,
    HospitalPublicSerializer,
    QualificationUpgradeSerializer,
    StaffInviteCreateSerializer,
    StaffJoinSerializer,
)
from .services import REQUIRED_VERIFICATION_STATUS, get_doctor, list_doctors
from .subscriptions import (
    create_razorpay_order,
    plan_details,
    verify_razorpay_signature,
)


OPENSTREETMAP_SEARCH_URL = 'https://nominatim.openstreetmap.org/search'
OPENSTREETMAP_USER_AGENT = 'GRAVIX-TECH-Directory/1.0 (+https://gravix.tech)'
OPENSTREETMAP_TIMEOUT_SECONDS = 8
OPENSTREETMAP_CACHE_TIMEOUT = 60 * 60
OPENSTREETMAP_SEARCH_LIMIT = 50
OVERPASS_ENDPOINTS = (
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
)
PINCODE_API_URL = 'https://api.postalpincode.in/pincode/'
PINCODE_TIMEOUT_SECONDS = 5
PINCODE_CACHE_TIMEOUT = 60 * 60 * 24
INDIA_PLACES_TIMEOUT_SECONDS = 5
INDIA_PLACES_CACHE_TIMEOUT = 60 * 60
INDIA_PLACES_LIMIT = 8
DIRECTORY_RESOLUTION_CACHE_TIMEOUT = 60 * 60
GOOGLE_MAPS_SEARCH_URL = 'https://www.google.com/maps/search/?api=1&query='
GOOGLE_PLACES_TEXT_SEARCH_URL = 'https://maps.googleapis.com/maps/api/place/textsearch/json'
GOOGLE_PLACES_TIMEOUT_SECONDS = 5
GOOGLE_PLACES_CACHE_TIMEOUT = 60 * 60
GOOGLE_PLACES_EMPTY_CACHE_TIMEOUT = 5 * 60
GOOGLE_PLACES_MAX_RESULTS = 12
GOOGLE_PLACES_QUERY_SUFFIX = 'clinic hospital'
GOOGLE_MAPS_LINK_TIMEOUT_SECONDS = 5
GOOGLE_MAPS_SUGGESTION_SOURCE = 'GOOGLE_MAPS_LINK'
GOOGLE_MAPS_ALLOWED_HOSTS = frozenset(
    {
        'google.com',
        'www.google.com',
        'maps.google.com',
        'google.co.in',
        'www.google.co.in',
        'maps.google.co.in',
    }
)
GOOGLE_MAPS_SHORT_LINK_HOSTS = frozenset({'maps.app.goo.gl', 'goo.gl'})
CLINIC_CLAIM_PATH = '/doctor-signup?claim=1'
PINCODE_PREFIX_FALLBACKS = {
    '110': {
        'area': 'New Delhi',
        'taluka': '',
        'district': 'New Delhi',
        'state': 'Delhi',
    },
    '226': {
        'area': 'Lucknow',
        'taluka': '',
        'district': 'Lucknow',
        'state': 'Uttar Pradesh',
    },
    '302': {
        'area': 'Jaipur',
        'taluka': '',
        'district': 'Jaipur',
        'state': 'Rajasthan',
    },
    '380': {
        'area': 'Ahmedabad',
        'taluka': '',
        'district': 'Ahmedabad',
        'state': 'Gujarat',
    },
    '395': {
        'area': 'Surat',
        'taluka': '',
        'district': 'Surat',
        'state': 'Gujarat',
    },
    '400': {
        'area': 'Mumbai',
        'taluka': '',
        'district': 'Mumbai',
        'state': 'Maharashtra',
    },
    '411': {
        'area': 'Pune',
        'taluka': '',
        'district': 'Pune',
        'state': 'Maharashtra',
    },
    '422': {
        'area': 'Nashik',
        'taluka': '',
        'district': 'Nashik',
        'state': 'Maharashtra',
    },
    '423': {
        'area': 'Malegaon',
        'taluka': 'Malegaon',
        'district': 'Nashik',
        'state': 'Maharashtra',
    },
    '431': {
        'area': 'Chhatrapati Sambhajinagar',
        'taluka': '',
        'district': 'Chhatrapati Sambhajinagar',
        'state': 'Maharashtra',
    },
    '440': {
        'area': 'Nagpur',
        'taluka': '',
        'district': 'Nagpur',
        'state': 'Maharashtra',
    },
    '452': {
        'area': 'Indore',
        'taluka': '',
        'district': 'Indore',
        'state': 'Madhya Pradesh',
    },
    '500': {
        'area': 'Hyderabad',
        'taluka': '',
        'district': 'Hyderabad',
        'state': 'Telangana',
    },
    '560': {
        'area': 'Bengaluru',
        'taluka': '',
        'district': 'Bengaluru Urban',
        'state': 'Karnataka',
    },
    '600': {
        'area': 'Chennai',
        'taluka': '',
        'district': 'Chennai',
        'state': 'Tamil Nadu',
    },
    '700': {
        'area': 'Kolkata',
        'taluka': '',
        'district': 'Kolkata',
        'state': 'West Bengal',
    },
}
PLACE_ALIASES = {
    'allahabad': 'Prayagraj',
    'aurangabad': 'Chhatrapati Sambhajinagar',
    'bangalore': 'Bengaluru',
    'baroda': 'Vadodara',
    'bombay': 'Mumbai',
    'calcutta': 'Kolkata',
    'cochin': 'Kochi',
    'gurgaon': 'Gurugram',
    'madras': 'Chennai',
    'mysore': 'Mysuru',
    'trivandrum': 'Thiruvananthapuram',
}
PINCODE_PREFIX_FALLBACKS = clinic_catalog.PINCODE_PREFIX_FALLBACKS
PLACE_ALIASES = {**PLACE_ALIASES, **clinic_catalog.PLACE_ALIASES}
DIRECTORY_BROAD_LOCATION_VALUES = {
    'all',
    'all cities',
    'all city',
    'all districts',
    'all district',
    'all talukas',
    'all taluka',
    'all states',
    'all state',
    'any city',
    'anywhere',
    'anywhere in india',
    'india',
}
DIRECTORY_CLINICAL_SEARCH_WORDS = {
    'allopathy',
    'allopathic',
    'ayurveda',
    'ayurvedic',
    'cancer',
    'cardiac',
    'cardiology',
    'cardiologist',
    'child',
    'children',
    'clinic',
    'clinics',
    'dental',
    'dentist',
    'dentistry',
    'dermatologist',
    'dermatology',
    'diabetes',
    'diabetologist',
    'diagnostic',
    'diagnostics',
    'doctor',
    'doctors',
    'dr',
    'ent',
    'eye',
    'fertility',
    'general',
    'gynaecologist',
    'gynaecology',
    'gynecologist',
    'gynecology',
    'health',
    'healthcare',
    'heart',
    'homeopathic',
    'homeopathy',
    'hospital',
    'hospitals',
    'ivf',
    'maternity',
    'medical',
    'medicine',
    'multi',
    'multispeciality',
    'multispecialty',
    'nephrology',
    'neurologist',
    'neurology',
    'obstetrician',
    'obstetrics',
    'oncology',
    'ophthalmologist',
    'ophthalmology',
    'orthopaedic',
    'orthopaedics',
    'ortho',
    'orthopedic',
    'orthopedics',
    'paediatric',
    'paediatrician',
    'paediatrics',
    'panchakarma',
    'pathology',
    'pedia',
    'pediatric',
    'pediatrician',
    'pediatrics',
    'peds',
    'physician',
    'physicians',
    'physio',
    'physiotherapy',
    'radiology',
    'skin',
    'specialist',
    'specialists',
    'speciality',
    'specialty',
    'surgeon',
    'surgeons',
    'urology',
    'women',
}
DIRECTORY_SEARCH_ALIASES = {
    'cardiology': ('cardiolog',),
    'cardiologist': ('cardiolog',),
    'dental': ('dentist', 'dental', 'dentistry'),
    'dentist': ('dentist', 'dental', 'dentistry'),
    'dentistry': ('dentist', 'dental', 'dentistry'),
    'gynaecology': ('gynec', 'gynaec', 'obstetric'),
    'gynaecologist': ('gynec', 'gynaec', 'obstetric'),
    'gynecology': ('gynec', 'gynaec', 'obstetric'),
    'gynecologist': ('gynec', 'gynaec', 'obstetric'),
    'orthopaedic': ('orthop',),
    'orthopaedics': ('orthop',),
    'orthopedic': ('orthop',),
    'orthopedics': ('orthop',),
    'paediatric': ('pediatric', 'paediatric', 'child'),
    'paediatrician': ('pediatric', 'paediatric'),
    'paediatrics': ('pediatric', 'paediatric', 'child'),
    'pediatric': ('pediatric', 'paediatric', 'child'),
    'pediatrician': ('pediatric', 'paediatric'),
    'pediatrics': ('pediatric', 'paediatric', 'child'),
}
DIRECTORY_SYSTEM_FILTERS = {
    'ALLOPATHY': ('ALLOPATHY', 'GENERAL'),
    'AYURVEDA': ('AYURVEDA',),
    'HOMEOPATHY': ('HOMEOPATHY',),
    'DENTAL': ('DENTISTRY',),
    'DENTISTRY': ('DENTISTRY',),
    'GENERAL': ('GENERAL',),
}


def _is_broad_location_query(value):
    text = ' '.join(str(value or '').strip().casefold().split())
    return not text or text in DIRECTORY_BROAD_LOCATION_VALUES


def _directory_filter_value(value):
    text = str(value or '').strip()
    if not text or _is_broad_location_query(text):
        return ''
    return text


def _is_clinical_search_text(value):
    for token in re.split(r'[^a-z0-9]+', str(value or '').casefold()):
        if token and token in DIRECTORY_CLINICAL_SEARCH_WORDS:
            return True
    return False


def _directory_search_token_filter(token):
    token_filter = Q()
    terms = [token, *DIRECTORY_SEARCH_ALIASES.get(token, ())]
    seen = set()
    for term in terms:
        cleaned = term.strip()
        if not cleaned or cleaned in seen:
            continue
        seen.add(cleaned)
        token_filter |= (
            Q(doctor__full_name__icontains=cleaned)
            | Q(clinic_name__icontains=cleaned)
            | Q(slug__icontains=cleaned)
            | Q(doctor__specialty__icontains=cleaned)
            | Q(doctor__council_reg_no__icontains=cleaned)
            | Q(doctor__medical_system__icontains=cleaned)
            | Q(doctor__clinic_city__icontains=cleaned)
            | Q(address__icontains=cleaned)
            | Q(state__icontains=cleaned)
            | Q(district__icontains=cleaned)
            | Q(taluka__icontains=cleaned)
            | Q(city__icontains=cleaned)
        )
        system_values = DIRECTORY_SYSTEM_FILTERS.get(cleaned.upper())
        if system_values:
            token_filter |= Q(doctor__medical_system__in=system_values)
    return token_filter


def _india_directory_verified_clinics(
    *,
    state,
    district,
    taluka,
    city,
    system,
    search,
    local_city='',
):
    queryset = ClinicWorkspace.objects.select_related('doctor').filter(
        is_active=True,
        doctor__is_active=True,
        doctor__verification_status=REQUIRED_VERIFICATION_STATUS,
    )

    system_key = str(system or '').strip().upper()
    if system_key and system_key != 'ALL':
        system_values = DIRECTORY_SYSTEM_FILTERS.get(
            system_key,
            (system_key,),
        )
        queryset = queryset.filter(
            doctor__medical_system__in=system_values,
        )

    if search:
        for token in re.split(r'\s+', search.casefold()):
            token = token.strip('.,;:()[]{}')
            if not token:
                continue
            queryset = queryset.filter(
                _directory_search_token_filter(token)
            )

    workspaces = list(
        queryset.order_by(
            'clinic_name',
            'doctor__full_name',
        )
    )
    if state or district or taluka or city:
        def matches_location(
            workspace,
            *,
            include_city=True,
            include_taluka=True,
        ):
            if not _location_filter_matches(state, workspace.state):
                return False
            if not _location_filter_matches(district, workspace.district):
                return False
            if include_taluka and not (
                _location_filter_matches(taluka, workspace.taluka)
                or _location_filter_matches(taluka, workspace.city)
                or _location_filter_matches(
                    taluka,
                    workspace.doctor.clinic_city,
                )
            ):
                return False
            if include_city and not (
                _location_filter_matches(city, workspace.city)
                or _location_filter_matches(
                    city,
                    workspace.doctor.clinic_city,
                )
                or _location_filter_matches(city, workspace.taluka)
            ):
                return False
            return True

        tiers = [(True, True)]
        if city:
            tiers.append((False, True))
        if taluka:
            tiers.append((False, False))
        selected_workspaces = []
        for include_city, include_taluka in tiers:
            has_remaining_filter = (
                (include_city and city)
                or (include_taluka and taluka)
                or district
                or state
            )
            if not has_remaining_filter:
                continue
            matched = [
                workspace
                for workspace in workspaces
                if matches_location(
                    workspace,
                    include_city=include_city,
                    include_taluka=include_taluka,
                )
            ]
            if matched:
                selected_workspaces = matched
                break
        workspaces = selected_workspaces
    if search and local_city:
        workspaces.sort(
            key=lambda workspace: (
                0
                if _location_filter_matches(
                    local_city,
                    workspace.city or workspace.doctor.clinic_city,
                )
                else 1
            )
        )

    return [
        {
            'id': str(workspace.id),
            'doctor_name': workspace.doctor.full_name,
            'clinic_name': workspace.clinic_name,
            'slug': workspace.slug,
            'medical_system': workspace.doctor.medical_system,
            'specialty': workspace.doctor.specialty,
            'council_reg_no': workspace.doctor.council_reg_no,
            'state': workspace.state,
            'district': workspace.district,
            'taluka': workspace.taluka,
            'city': workspace.city,
            'address': workspace.address,
            'google_maps_url': workspace.google_maps_url,
            'consultation_fee': workspace.consultation_fee,
            'verified': True,
        }
        for workspace in workspaces
    ]


def _imported_directory_queryset(*, search, system):
    queryset = PublicClinicDirectory.objects.all()
    system_key = str(system or '').strip().upper()
    if system_key and system_key != 'ALL':
        allowed = set(
            clinic_catalog.SYSTEM_FILTER_VALUES.get(system_key, {system_key})
        )
        allowed.add(system_key)
        if system_key in {'HOSPITAL', 'MULTI SPECIALTY', 'MULTISPECIALTY'}:
            queryset = queryset.filter(
                Q(medical_system__in=allowed)
                | (
                    Q(medical_system='ALLOPATHY')
                    & (
                        Q(name__icontains='hospital')
                        | Q(specialty__icontains='hospital')
                    )
                )
            )
        else:
            queryset = queryset.filter(medical_system__in=allowed)
    tokens = [
        token.strip('.,;:()[]{}')
        for token in str(search or '').casefold().split()
        if token.strip('.,;:()[]{}')
    ]
    candidate_tokens = [
        token for token in tokens
        if token not in clinic_catalog.SEARCH_STOP_WORDS
        and not re.fullmatch(r'\d{6}', token)
    ]
    for token in (candidate_tokens or tokens):
        token_filter = Q()
        seen = set()
        for term in (token, *clinic_catalog.SEARCH_SYNONYMS.get(token, ())):
            cleaned = term.strip()
            if not cleaned or cleaned in seen:
                continue
            seen.add(cleaned)
            for field in (
                'name',
                'specialty',
                'medical_system',
                'address',
                'city',
                'taluka',
                'district',
                'state',
                'pincode',
            ):
                token_filter |= Q(**{f'{field}__icontains': cleaned})
        queryset = queryset.filter(token_filter)
    return queryset


def _imported_directory_location_tiers(
    *,
    state,
    district,
    taluka,
    city,
    pincode,
):
    tiers = []
    if pincode:
        tiers.append(Q(pincode=pincode))
    if city:
        city_filter = Q(city__icontains=city) | Q(taluka__icontains=city)
        if district:
            city_filter &= Q(district__icontains=district)
        if state:
            city_filter &= Q(state__icontains=state)
        tiers.append(city_filter)
    if taluka:
        taluka_filter = Q(taluka__icontains=taluka) | Q(city__icontains=taluka)
        if district:
            taluka_filter &= Q(district__icontains=district)
        if state:
            taluka_filter &= Q(state__icontains=state)
        tiers.append(taluka_filter)
    if district:
        district_filter = Q(district__icontains=district)
        if state:
            district_filter &= Q(state__icontains=state)
        tiers.append(district_filter)
    if state:
        tiers.append(Q(state__icontains=state))
    return tiers


def _india_directory_imported_clinics(
    *,
    state,
    district,
    taluka,
    city,
    pincode,
    search,
    system,
    limit=50,
):
    queryset = _imported_directory_queryset(search=search, system=system)
    tiers = _imported_directory_location_tiers(
        state=state,
        district=district,
        taluka=taluka,
        city=city,
        pincode=pincode,
    )
    ordered = queryset.order_by('name', 'id')
    if not tiers:
        system_key = str(system or '').strip().upper()
        if not search and (not system_key or system_key == 'ALL'):
            return []
        return list(ordered[:limit])
    for tier in tiers:
        rows = list(ordered.filter(tier)[:limit])
        if rows:
            return rows
    return []


def _format_imported_directory_clinic(record):
    location_parts = []
    seen_locations = set()
    for part in (
        record.taluka,
        record.city,
        record.district,
        record.state,
        record.pincode,
    ):
        cleaned = str(part or '').strip()
        key = cleaned.casefold()
        if cleaned and key not in seen_locations:
            seen_locations.add(key)
            location_parts.append(cleaned)
    location_fallback = ', '.join(location_parts)
    address = record.address or location_fallback
    maps_url = (record.google_maps_url or '').strip()
    if not maps_url:
        if record.latitude is not None and record.longitude is not None:
            maps_url = (
                f'{GOOGLE_MAPS_SEARCH_URL}{record.latitude},{record.longitude}'
            )
        else:
            maps_parts = []
            seen_map_parts = set()
            for value in (
                record.name,
                address,
                record.city,
                record.taluka,
                record.district,
                record.state,
                record.pincode,
            ):
                for piece in str(value or '').split(','):
                    token = ' '.join(piece.split())
                    token_key = token.casefold()
                    if token and token_key not in seen_map_parts:
                        seen_map_parts.add(token_key)
                        maps_parts.append(token)
            maps_url = (
                f'{GOOGLE_MAPS_SEARCH_URL}{quote_plus(", ".join(maps_parts))}'
            )
    area = record.city or record.taluka or record.district or record.state
    city = record.city or ''
    taluka = record.taluka or ''
    district = record.district or ''
    state = record.state or ''
    pincode = record.pincode or ''
    return {
        'osm_id': record.external_id,
        'name': record.name,
        'specialty': record.specialty or 'General Clinic',
        'address': address,
        'city': city,
        'taluka': taluka,
        'district': district,
        'state': state,
        'pincode': pincode,
        'medical_system': record.medical_system or 'ALLOPATHY',
        'google_maps_url': maps_url,
        'verified': False,
        'source': record.source or 'public_clinic_directory',
        'claim_url': CLINIC_CLAIM_PATH,
        'claim_prefill': _claim_prefill(
            clinic_name=record.name,
            address=address,
            area=area,
            taluka=taluka,
            district=district,
            state=state,
            pincode=pincode,
            google_maps_url=maps_url,
        ),
    }


def _public_map_cache_key(
    *,
    state,
    district,
    taluka,
    city,
    pincode='',
    lat=None,
    lon=None,
):
    parts = [
        quote_plus((part or '').strip().casefold())
        for part in (state, district, taluka, city, pincode)
    ]
    if lat is not None and lon is not None:
        parts.extend((f'{lat:.5f}', f'{lon:.5f}'))
    else:
        parts.extend(('', ''))
    return 'india-directory:osm:v3:' + ':'.join(parts)


def _public_map_location_text(
    *,
    state,
    district,
    taluka,
    city,
    pincode='',
):
    parts = []
    seen = set()
    for part in (city, taluka, district, state, pincode):
        cleaned = str(part or '').strip()
        key = cleaned.casefold()
        if cleaned and key not in seen:
            seen.add(key)
            parts.append(cleaned)
    if parts:
        parts.append('India')
    return ', '.join(parts)


def _parse_coordinate(value, *, minimum, maximum):
    if value is None or value == '':
        return None
    try:
        number = float(str(value).strip())
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number < minimum or number > maximum:
        return None
    return number


def _read_public_map_json(
    request,
    *,
    timeout=OPENSTREETMAP_TIMEOUT_SECONDS,
):
    response = urllib.request.urlopen(
        request,
        timeout=timeout,
    )
    try:
        payload = response.read()
        if not isinstance(payload, (bytes, bytearray, str)):
            entered = response.__enter__()
            try:
                payload = entered.read()
            finally:
                response.__exit__(None, None, None)
        if isinstance(payload, (bytes, bytearray)):
            payload = payload.decode('utf-8')
        return json.loads(payload)
    finally:
        close = getattr(response, 'close', None)
        if callable(close):
            close()


def _valid_coordinates(lat, lon):
    latitude = _parse_coordinate(lat, minimum=-90, maximum=90)
    longitude = _parse_coordinate(lon, minimum=-180, maximum=180)
    if latitude is None or longitude is None:
        return None
    return latitude, longitude


def _geocode_location(
    *,
    state,
    district,
    taluka,
    city,
    pincode='',
    lat=None,
    lon=None,
):
    direct = _valid_coordinates(lat, lon)
    if direct is not None:
        return direct
    query = _public_map_location_text(
        state=state,
        district=district,
        taluka=taluka,
        city=city,
        pincode=pincode,
    )
    if not query:
        return None
    params = {
        'format': 'json',
        'limit': 1,
        'q': query,
        'countrycodes': 'in',
    }
    url = f'{OPENSTREETMAP_SEARCH_URL}?{urlencode(params)}'
    try:
        request = urllib.request.Request(
            url,
            headers={
                'User-Agent': OPENSTREETMAP_USER_AGENT,
                'Accept': 'application/json',
            },
        )
        payload = _read_public_map_json(request)
        if isinstance(payload, list) and payload:
            first = payload[0] if isinstance(payload[0], dict) else {}
            coordinates = _valid_coordinates(
                first.get('lat'),
                first.get('lon'),
            )
            if coordinates is not None:
                return coordinates
    except Exception:
        pass
    return None


def _overpass_query(lat, lon):
    radius = 10000
    return (
        '[out:json][timeout:25];('
        f'node["amenity"~"clinic|hospital|doctors"](around:{radius},{lat},{lon});'
        f'way["amenity"~"clinic|hospital|doctors"](around:{radius},{lat},{lon});'
        f'node["healthcare"](around:{radius},{lat},{lon});'
        f'way["healthcare"](around:{radius},{lat},{lon});'
        ');out center 50;'
    )


def _as_dict(value):
    return value if isinstance(value, dict) else {}


def _first_text(*values):
    for value in values:
        if value is None:
            continue
        text = str(value).strip()
        if text:
            return text
    return ''


def _public_map_entries(payload):
    if isinstance(payload, list):
        return [item for item in payload if isinstance(item, dict)]
    if isinstance(payload, dict):
        elements = payload.get('elements')
        if isinstance(elements, list):
            return [item for item in elements if isinstance(item, dict)]
    return []


def _public_map_location(
    requested,
    *,
    tags,
    address,
    tag_keys,
    address_keys,
):
    if requested:
        return requested
    tag_value = _first_text(*(tags.get(key) for key in tag_keys))
    if tag_value:
        return tag_value
    return _first_text(*(address.get(key) for key in address_keys))


def _public_map_address(
    item,
    *,
    tags,
    address,
    fallback,
):
    display_name = _first_text(item.get('display_name'))
    if display_name:
        return display_name
    full = _first_text(tags.get('addr:full'), tags.get('address'))
    if full:
        return full

    parts = []
    for value in (
        tags.get('addr:housenumber'),
        tags.get('addr:street')
        or tags.get('addr:place')
        or tags.get('addr:neighbourhood'),
        tags.get('addr:suburb'),
        tags.get('addr:city')
        or tags.get('addr:town')
        or tags.get('addr:village'),
        tags.get('addr:state'),
        address.get('house_number'),
        address.get('road'),
        address.get('suburb'),
        address.get('city')
        or address.get('town')
        or address.get('village'),
        address.get('county'),
        address.get('state'),
    ):
        text = _first_text(value)
        if text and text.casefold() not in {part.casefold() for part in parts}:
            parts.append(text)
    if parts:
        return ', '.join(parts)
    return fallback


def _infer_public_medical_system(item, tags, name):
    values = [
        name,
        tags.get('healthcare:speciality'),
        tags.get('healthcare:specialty'),
        tags.get('speciality'),
        tags.get('specialty'),
        tags.get('medical_system'),
        tags.get('healthcare'),
        tags.get('amenity'),
        tags.get('description'),
        item.get('type'),
    ]
    text = ' '.join(str(value) for value in values if value).casefold()
    for label, needles in (
        ('Ayurveda', ('ayurved',)),
        ('Homeopathy', ('homeopath', 'homoeopath')),
        ('Dental', ('dental', 'dentist', 'orthodont')),
        ('Unani', ('unani',)),
        ('Siddha', ('siddha',)),
        ('Naturopathy', ('naturopath',)),
        ('Physiotherapy', ('physiotherap',)),
        ('Allopathy', ('allopath',)),
    ):
        if any(needle in text for needle in needles):
            return label
    return 'General Clinic'


def _infer_public_specialty(item, tags, name, medical_system):
    if medical_system not in {'Allopathy', 'General Clinic'}:
        return {
            'Dental': 'Dentistry',
            'Ayurveda': 'Ayurveda',
            'Homeopathy': 'Homeopathy',
        }.get(medical_system, medical_system)
    explicit = _first_text(
        tags.get('healthcare:speciality'),
        tags.get('healthcare:specialty'),
        tags.get('speciality'),
        tags.get('specialty'),
    )
    if explicit:
        primary = explicit.split(';', 1)[0].strip()
        if primary and primary.casefold() not in {'general', 'hospital'}:
            return primary[:1].upper() + primary[1:]
    values = [
        name,
        tags.get('healthcare:speciality'),
        tags.get('healthcare:specialty'),
        tags.get('speciality'),
        tags.get('specialty'),
        tags.get('description'),
        tags.get('amenity'),
    ]
    text = ' '.join(str(value) for value in values if value).casefold()
    for label, needles in (
        ('Cardiology', ('cardi', 'heart')),
        ('Oncology', ('onco', 'cancer')),
        ('Orthopaedics', ('orthop', 'ortho ', 'joint')),
        ('Pediatrics', ('pediatr', 'paediatr', 'child')),
        ("Gynecology & Maternity", ('gynec', 'gynaec', 'maternity', 'obstetric', 'women')),
        ('Ophthalmology', ('ophthalm', 'eye care', 'eye hospital')),
        ('ENT', ('ent ', 'ear nose throat')),
        ('Dermatology', ('dermat', 'skin')),
        ('Neurology', ('neuro', 'brain')),
        ('Nephrology', ('nephro', 'kidney', 'dialysis')),
        ('Gastroenterology', ('gastro',)),
        ('Endocrinology & Diabetes', ('diabet', 'endocrin')),
        ('Diagnostics', ('diagnostic', 'imaging', 'pathology', 'radiology')),
        ('Multi-Specialty', ('multi', 'super special', 'super speciality', 'super specialty')),
    ):
        if any(needle in text for needle in needles):
            return label
    if 'hospital' in text or tags.get('amenity') == 'hospital':
        return 'Multi-Specialty'
    return 'General Clinic'


def _claim_prefill(
    *,
    clinic_name,
    address,
    area,
    taluka,
    district,
    state,
    pincode,
    google_maps_url,
):
    return {
        'clinic_name': clinic_name,
        'address': address,
        'area': area,
        'city': area,
        'taluka': taluka,
        'district': district,
        'state': state,
        'pincode': pincode,
        'google_maps_url': google_maps_url,
    }


def _extract_pincode(value):
    text = str(value or '').strip()
    if not text:
        return ''
    if re.fullmatch(r'\d{6}', text):
        return text
    collapsed = re.sub(r'[\s-]+', '', text)
    if re.fullmatch(r'\d{6}', collapsed):
        return collapsed
    match = re.fullmatch(
        r'(?i)(?:pin(?:code)?\s*[:#-]?\s*)(\d{6})',
        text,
    )
    return match.group(1) if match else ''


def _extract_postal_code_from_text(value):
    match = re.search(r'(?<!\d)([1-9]\d{5})(?!\d)', str(value or ''))
    return match.group(1) if match else ''


def _normalize_directory_text(value):
    return ' '.join(str(value or '').split())


def build_exact_google_maps_search_url(query, location=''):
    normalized_query = _normalize_directory_text(query)
    if not normalized_query:
        return ''
    encoded_query = quote_plus(normalized_query)
    normalized_location = _normalize_directory_text(location)
    if normalized_location:
        encoded_query = f'{encoded_query}+{quote_plus(normalized_location)}'
    return f'{GOOGLE_MAPS_SEARCH_URL}{encoded_query}'


def _directory_exact_location_text(*, explicit_location, structured):
    explicit = _normalize_directory_text(explicit_location)
    if explicit:
        return explicit
    parts = []
    seen = set()
    for value in (
        structured.get('city'),
        structured.get('taluka'),
        structured.get('district'),
        structured.get('state'),
        structured.get('pincode'),
    ):
        cleaned = _normalize_directory_text(value)
        key = cleaned.casefold()
        if cleaned and key not in seen:
            seen.add(key)
            parts.append(cleaned)
    return ', '.join(parts)


def _google_places_api_key():
    return str(os.environ.get('GOOGLE_PLACES_API_KEY') or '').strip()


def _classify_google_place(name, type_values=None):
    type_list = []
    if isinstance(type_values, (list, tuple, set)):
        type_list = [str(item) for item in type_values if item]
    text = f'{_normalize_directory_text(name)} {" ".join(type_list)}'.casefold()
    if 'ayurved' in text:
        return 'Ayurveda', 'AYURVEDA'
    if 'homeopath' in text or 'homoeopath' in text:
        return 'Homeopathy', 'HOMEOPATHY'
    if 'dental' in text or 'dentist' in text:
        return 'Dental Care', 'DENTISTRY'
    if 'hospital' in text:
        return 'Multi-Specialty Hospital', 'HOSPITAL'
    return 'General Clinic', 'ALLOPATHY'


def _format_google_places_clinic(
    place,
    index,
    *,
    state,
    district,
    taluka,
    city,
    pincode,
):
    if not isinstance(place, dict):
        return None
    if _first_text(place.get('business_status')).upper() == 'CLOSED_PERMANENTLY':
        return None
    name = _normalize_directory_text(place.get('name'))
    if not name:
        return None
    place_id = _normalize_directory_text(place.get('place_id'))
    formatted_address = _normalize_directory_text(
        _first_text(place.get('formatted_address'), place.get('vicinity'))
    )
    resolved_pincode = (
        _extract_pincode(pincode)
        or _extract_postal_code_from_text(formatted_address)
    )
    fallback = _pincode_prefix_fallback(resolved_pincode) if resolved_pincode else {}
    resolved_state = (
        _normalize_directory_text(state)
        or _first_text(fallback.get('state'))
    )
    resolved_district = (
        _normalize_directory_text(district)
        or _first_text(fallback.get('district'))
    )
    resolved_city = (
        _normalize_directory_text(city)
        or _first_text(fallback.get('area'))
    )
    resolved_taluka = (
        _normalize_directory_text(taluka)
        or _first_text(fallback.get('taluka'))
    )
    geometry = _as_dict(place.get('geometry'))
    location = _as_dict(geometry.get('location'))
    coordinates = _valid_coordinates(location.get('lat'), location.get('lng'))
    latitude = coordinates[0] if coordinates is not None else None
    longitude = coordinates[1] if coordinates is not None else None
    resolved_address = formatted_address or ', '.join(
        _location_parts(
            resolved_taluka,
            resolved_city,
            resolved_district,
            resolved_state,
            resolved_pincode,
        )
    )
    specialty, medical_system = _classify_google_place(
        name,
        place.get('types'),
    )
    if place_id:
        maps_url = (
            f'{GOOGLE_MAPS_SEARCH_URL}{quote_plus(name)}'
            f'&query_place_id={quote_plus(place_id)}'
        )
    elif coordinates is not None:
        maps_url = f'{GOOGLE_MAPS_SEARCH_URL}{latitude},{longitude}'
    else:
        maps_url = build_exact_google_maps_search_url(
            name,
            _directory_exact_location_text(
                explicit_location='',
                structured={
                    'city': resolved_city,
                    'taluka': resolved_taluka,
                    'district': resolved_district,
                    'state': resolved_state,
                    'pincode': resolved_pincode,
                },
            ),
        )
    area = (
        resolved_city
        or resolved_taluka
        or resolved_district
        or resolved_state
    )
    return {
        'osm_id': (
            f'google-places-{place_id}'
            if place_id
            else f'google-places-{index + 1}'
        ),
        'name': name,
        'specialty': specialty,
        'address': resolved_address,
        'city': resolved_city,
        'taluka': resolved_taluka,
        'district': resolved_district,
        'state': resolved_state,
        'pincode': resolved_pincode,
        'medical_system': medical_system,
        'google_maps_url': maps_url,
        'verified': False,
        'source': 'google_places',
        'place_id': place_id,
        'formatted_address': formatted_address,
        'lat': latitude,
        'lng': longitude,
        'claim_url': CLINIC_CLAIM_PATH,
        'claim_prefill': _claim_prefill(
            clinic_name=name,
            address=resolved_address,
            area=area,
            taluka=resolved_taluka,
            district=resolved_district,
            state=resolved_state,
            pincode=resolved_pincode,
            google_maps_url=maps_url,
        ),
    }


def _google_places_cache_key(query_text, api_key):
    digest = hashlib.sha256(
        f'{api_key}|{query_text.casefold()}'.encode('utf-8')
    ).hexdigest()
    return f'india-directory:google-places:v1:{digest}'


def _fetch_google_places_clinics(
    *,
    query,
    location,
    state='',
    district='',
    taluka='',
    city='',
    pincode='',
):
    api_key = _google_places_api_key()
    normalized_query = _normalize_directory_text(query)
    if not api_key or not normalized_query:
        return []
    normalized_location = _normalize_directory_text(location)
    query_text = ' '.join(
        part
        for part in (
            normalized_query,
            GOOGLE_PLACES_QUERY_SUFFIX,
            normalized_location,
        )
        if part
    )
    cache_key = _google_places_cache_key(query_text, api_key)
    cached = cache.get(cache_key)
    if isinstance(cached, list):
        return cached
    if cache.get(f'{cache_key}:empty'):
        return []
    params = {
        'query': query_text,
        'region': 'in',
        'key': api_key,
    }
    url = f'{GOOGLE_PLACES_TEXT_SEARCH_URL}?{urlencode(params)}'
    results = []
    request_succeeded = False
    try:
        request = urllib.request.Request(
            url,
            headers={
                'User-Agent': OPENSTREETMAP_USER_AGENT,
                'Accept': 'application/json',
            },
        )
        payload = _read_public_map_json(
            request,
            timeout=GOOGLE_PLACES_TIMEOUT_SECONDS,
        )
        if isinstance(payload, dict):
            status_value = _first_text(payload.get('status')).upper()
            raw_results = payload.get('results')
            if status_value in {'', 'OK', 'ZERO_RESULTS'}:
                request_succeeded = True
                if isinstance(raw_results, list):
                    for index, place in enumerate(
                        raw_results[: GOOGLE_PLACES_MAX_RESULTS * 2]
                    ):
                        formatted = _format_google_places_clinic(
                            place,
                            index,
                            state=state,
                            district=district,
                            taluka=taluka,
                            city=city,
                            pincode=pincode,
                        )
                        if formatted is None:
                            continue
                        results.append(formatted)
                        if len(results) >= GOOGLE_PLACES_MAX_RESULTS:
                            break
    except Exception:
        results = []
        request_succeeded = False
    if results:
        cache.set(
            cache_key,
            results,
            timeout=GOOGLE_PLACES_CACHE_TIMEOUT,
        )
    elif request_succeeded:
        cache.set(
            f'{cache_key}:empty',
            True,
            timeout=GOOGLE_PLACES_EMPTY_CACHE_TIMEOUT,
        )
    return results


def _format_public_map_clinics(
    payload,
    *,
    state,
    district,
    taluka,
    city,
    pincode='',
):
    formatted = []
    for index, item in enumerate(_public_map_entries(payload)):
        tags = _as_dict(item.get('tags'))
        extratags = _as_dict(item.get('extratags'))
        if extratags:
            tags = {**extratags, **tags}
        address = _as_dict(item.get('address'))

        name = _first_text(
            item.get('name'),
            tags.get('name'),
            tags.get('operator'),
        )
        if not name:
            display_name = _first_text(item.get('display_name'))
            if display_name:
                name = display_name.split(',', 1)[0].strip()
        if not name:
            continue

        resolved_city = _public_map_location(
            city,
            tags=tags,
            address=address,
            tag_keys=('addr:city', 'addr:town', 'addr:village'),
            address_keys=('city', 'town', 'village'),
        )
        resolved_taluka = _public_map_location(
            taluka,
            tags=tags,
            address=address,
            tag_keys=('addr:suburb', 'addr:district'),
            address_keys=('suburb', 'county'),
        )
        resolved_district = _public_map_location(
            district,
            tags=tags,
            address=address,
            tag_keys=('addr:county', 'addr:district'),
            address_keys=('county', 'state_district'),
        )
        resolved_state = _public_map_location(
            state,
            tags=tags,
            address=address,
            tag_keys=('addr:state',),
            address_keys=('state',),
        )
        resolved_pincode = _first_text(
            pincode,
            _extract_pincode(
                _first_text(
                    tags.get('addr:postcode'),
                    address.get('postcode'),
                )
            ),
        )
        fallback_address = (
            resolved_city
            or resolved_taluka
            or resolved_district
            or resolved_state
        )
        location_label = (
            resolved_city
            or resolved_taluka
            or resolved_district
            or resolved_state
        )
        resolved_address = _public_map_address(
            item,
            tags=tags,
            address=address,
            fallback=fallback_address,
        )

        center = _as_dict(item.get('center'))
        lat = _first_text(item.get('lat'), center.get('lat'))
        lon = _first_text(item.get('lon'), center.get('lon'))
        if lat and lon:
            maps_url = (
                'https://www.google.com/maps/search/?api=1&query='
                f'{lat},{lon}'
            )
        else:
            maps_url = clinic_catalog.build_google_maps_url(
                name,
                resolved_address,
                location_label,
                resolved_state,
            )

        osm_id = item.get('osm_id')
        if osm_id in (None, ''):
            osm_id = item.get('id')
        if osm_id in (None, ''):
            osm_id = item.get('place_id')
        if osm_id in (None, ''):
            osm_id = f'osm-{index + 1}'

        medical_system = _infer_public_medical_system(item, tags, name)
        formatted.append(
            {
                'osm_id': osm_id,
                'name': name,
                'specialty': _infer_public_specialty(
                    item,
                    tags,
                    name,
                    medical_system,
                ),
                'address': resolved_address,
                'city': resolved_city,
                'taluka': resolved_taluka,
                'district': resolved_district,
                'state': resolved_state,
                'pincode': resolved_pincode,
                'medical_system': medical_system,
                'google_maps_url': maps_url,
                'verified': False,
                'source': 'openstreetmap',
                'claim_url': CLINIC_CLAIM_PATH,
                'claim_prefill': _claim_prefill(
                    clinic_name=name,
                    address=resolved_address,
                    area=resolved_city or resolved_taluka or resolved_district,
                    taluka=resolved_taluka,
                    district=resolved_district,
                    state=resolved_state,
                    pincode=resolved_pincode,
                    google_maps_url=maps_url,
                ),
            }
        )
    return formatted


def _normalize_match_text(value):
    cleaned = re.sub(r'[\W_]+', ' ', str(value or '').casefold())
    return ' '.join(cleaned.split())


def _location_filter_matches(requested, stored):
    requested_text = _normalize_match_text(requested)
    if not requested_text:
        return True
    stored_text = _normalize_match_text(stored)
    if not stored_text:
        return False
    if requested_text == stored_text:
        return True
    shorter, longer = sorted((requested_text, stored_text), key=len)
    if len(shorter) >= 3 and shorter in longer:
        return True
    requested_tokens = {
        token for token in requested_text.split() if len(token) >= 3
    }
    stored_tokens = {
        token for token in stored_text.split() if len(token) >= 3
    }
    return bool(requested_tokens & stored_tokens)


def _clinic_names_match(left, right):
    left_normalized = _normalize_match_text(left)
    right_normalized = _normalize_match_text(right)
    if not left_normalized or not right_normalized:
        return False
    if left_normalized == right_normalized:
        return True
    shorter, longer = sorted(
        (left_normalized, right_normalized),
        key=len,
    )
    if len(shorter) >= 6 and shorter in longer:
        return True
    if SequenceMatcher(None, left_normalized, right_normalized).ratio() >= 0.86:
        return True
    left_tokens = set(left_normalized.split())
    right_tokens = set(right_normalized.split())
    if left_tokens and right_tokens:
        shared = left_tokens & right_tokens
        minimum = min(len(left_tokens), len(right_tokens))
        if len(shared) >= 2 and len(shared) / minimum >= 0.75:
            return True
    return False


def _public_map_matches_verified(item, verified_clinics):
    for clinic in verified_clinics:
        if not _clinic_names_match(
            item.get('name'),
            clinic.get('clinic_name') or clinic.get('name'),
        ):
            continue
        public_city = item.get('city')
        verified_city = clinic.get('city')
        if (
            _normalize_match_text(public_city)
            and _normalize_match_text(verified_city)
            and not _location_filter_matches(public_city, verified_city)
        ):
            continue
        return True
    return False


def _location_parts(*values):
    parts = []
    seen = set()
    for value in values:
        text = str(value or '').strip()
        if not text:
            continue
        normalized = _normalize_match_text(text)
        if normalized and normalized not in seen:
            seen.add(normalized)
            parts.append(text)
    return parts


def _overpass_public_map_items(
    *,
    lat,
    lon,
    state,
    district,
    taluka,
    city,
    pincode='',
):
    query = _overpass_query(lat, lon)
    payload = None
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            request = urllib.request.Request(
                endpoint,
                data=urlencode({'data': query}).encode('utf-8'),
                headers={
                    'User-Agent': OPENSTREETMAP_USER_AGENT,
                    'Accept': 'application/json',
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
            )
            payload = _read_public_map_json(request)
            if isinstance(payload, dict) and isinstance(
                payload.get('elements'),
                list,
            ):
                break
            payload = None
        except Exception:
            payload = None
            continue
    try:
        return _format_public_map_clinics(
            payload or {},
            state=state,
            district=district,
            taluka=taluka,
            city=city,
            pincode=pincode,
        )
    except Exception:
        return []


def _fetch_public_map_clinics(
    *,
    state,
    district,
    taluka,
    city,
    pincode='',
    lat=None,
    lon=None,
):
    catalog_items = clinic_catalog.catalog_clinics_for_location(
        state=state,
        district=district,
        taluka=taluka,
        city=city,
        pincode=pincode,
    )
    direct_coordinates = _valid_coordinates(lat, lon)
    location_text = _public_map_location_text(
        state=state,
        district=district,
        taluka=taluka,
        city=city,
        pincode=pincode,
    )
    if not catalog_items and direct_coordinates is None and not location_text:
        return []

    cache_key = _public_map_cache_key(
        state=state,
        district=district,
        taluka=taluka,
        city=city,
        pincode=pincode,
        lat=direct_coordinates[0] if direct_coordinates else None,
        lon=direct_coordinates[1] if direct_coordinates else None,
    )
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    coords = _geocode_location(
        state=state,
        district=district,
        taluka=taluka,
        city=city,
        pincode=pincode,
        lat=lat,
        lon=lon,
    )
    osm_items = []
    if coords is not None:
        resolved_lat, resolved_lon = coords
        osm_items = _overpass_public_map_items(
            lat=resolved_lat,
            lon=resolved_lon,
            state=state,
            district=district,
            taluka=taluka,
            city=city,
            pincode=pincode,
        )

    items = [*catalog_items, *osm_items]
    if items:
        cache.set(cache_key, items, timeout=OPENSTREETMAP_CACHE_TIMEOUT)
    return items


def _nominatim_autocomplete_result(item):
    if not isinstance(item, dict):
        return None
    address = _as_dict(item.get('address'))
    display_name = _first_text(item.get('display_name'))
    locality = _first_text(
        address.get('village'),
        address.get('town'),
        address.get('hamlet'),
        address.get('neighbourhood'),
        address.get('locality'),
        address.get('quarter'),
        address.get('residential'),
        address.get('suburb'),
        item.get('name'),
        address.get('city_district'),
        address.get('city'),
    )
    district = _first_text(
        address.get('state_district'),
        address.get('district'),
        address.get('county'),
    )
    taluka = _first_text(
        address.get('taluka'),
        address.get('tehsil'),
        address.get('subdistrict'),
        address.get('sub_district'),
    )
    if not taluka:
        county = _first_text(address.get('county'))
        if (
            county
            and _normalize_match_text(county)
            not in {
                _normalize_match_text(district),
                _normalize_match_text(locality),
            }
        ):
            taluka = county
    if not taluka:
        suburb = _first_text(address.get('suburb'))
        if (
            suburb
            and _normalize_match_text(suburb)
            != _normalize_match_text(locality)
        ):
            taluka = suburb
    if not taluka:
        city_district = _first_text(address.get('city_district'))
        if city_district and _normalize_match_text(city_district) not in {
            _normalize_match_text(locality),
            _normalize_match_text(district),
        }:
            taluka = city_district
    state = _first_text(address.get('state'))
    if not locality and display_name:
        locality = display_name.split(',', 1)[0].strip()
    label = display_name or ', '.join(
        _location_parts(locality, taluka, district, state, 'India')
    )
    if not label:
        return None
    return {
        'label': label,
        'locality': locality,
        'taluka': taluka,
        'district': district,
        'state': state,
        'lat': _parse_coordinate(item.get('lat'), minimum=-90, maximum=90),
        'lon': _parse_coordinate(item.get('lon'), minimum=-180, maximum=180),
    }


def _postal_autocomplete_results(payload, pincode):
    blocks = payload if isinstance(payload, list) else [payload]
    results = []
    seen = set()
    for block in blocks:
        if not isinstance(block, dict):
            continue
        status_text = _first_text(block.get('Status')).casefold()
        if status_text and status_text != 'success':
            continue
        offices = block.get('PostOffice')
        if not isinstance(offices, list):
            continue
        for office in offices:
            if not isinstance(office, dict):
                continue
            locality = _first_text(office.get('Name'))
            taluka = _first_text(
                office.get('Taluk'),
                office.get('Taluka'),
                office.get('Block'),
            )
            district = _first_text(office.get('District'))
            state = _first_text(office.get('State'))
            postcode = _first_text(office.get('Pincode'), pincode)
            parts = _location_parts(locality, taluka, district, state)
            label = ', '.join(parts)
            if postcode:
                label = f'{label} - {postcode}' if label else postcode
            if not label:
                continue
            key = (label.casefold(), postcode)
            if key in seen:
                continue
            seen.add(key)
            results.append(
                {
                    'label': label,
                    'locality': locality,
                    'taluka': taluka,
                    'district': district,
                    'state': state,
                    'lat': _parse_coordinate(
                        _first_text(
                            office.get('Latitude'),
                            office.get('latitude'),
                        ),
                        minimum=-90,
                        maximum=90,
                    ),
                    'lon': _parse_coordinate(
                        _first_text(
                            office.get('Longitude'),
                            office.get('longitude'),
                        ),
                        minimum=-180,
                        maximum=180,
                    ),
                }
            )
    return results


def _pincode_prefix_fallback(pincode):
    return clinic_catalog.pincode_prefix_fallback(pincode)


def _postal_fallback_results(pincode):
    fallback = _pincode_prefix_fallback(pincode)
    if not fallback:
        return []
    area = _first_text(fallback.get('area'))
    taluka = _first_text(fallback.get('taluka'))
    district = _first_text(fallback.get('district'))
    state = _first_text(fallback.get('state'))
    label = ', '.join(_location_parts(area, taluka, district, state))
    if label and pincode:
        label = f'{label} - {pincode}'
    elif state and pincode:
        label = f'PIN {pincode}, {state}'
    elif not label:
        label = f'PIN {pincode}, India'
    return [
        {
            'label': label,
            'locality': area,
            'taluka': taluka,
            'district': district,
            'state': state,
            'lat': None,
            'lon': None,
        }
    ]


def _fetch_postal_places(pincode):
    cache_key = f'india-places:pincode:{pincode}'
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    results = []
    try:
        request = urllib.request.Request(
            f'{PINCODE_API_URL}{pincode}',
            headers={
                'User-Agent': OPENSTREETMAP_USER_AGENT,
                'Accept': 'application/json',
            },
        )
        payload = _read_public_map_json(
            request,
            timeout=PINCODE_TIMEOUT_SECONDS,
        )
        results = _postal_autocomplete_results(payload, pincode)
    except Exception:
        results = []
    if not results:
        results = _postal_fallback_results(pincode)
    cache.set(
        cache_key,
        results,
        timeout=PINCODE_CACHE_TIMEOUT if results else 300,
    )
    return results


def _fetch_nominatim_places(query):
    normalized_query = ' '.join(query.casefold().split())
    cache_key = (
        'india-places:nominatim:' + quote_plus(normalized_query)
    )
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    params = {
        'format': 'json',
        'addressdetails': 1,
        'countrycodes': 'in',
        'limit': INDIA_PLACES_LIMIT,
        'q': query,
    }
    url = f'{OPENSTREETMAP_SEARCH_URL}?{urlencode(params)}'
    results = []
    try:
        request = urllib.request.Request(
            url,
            headers={
                'User-Agent': OPENSTREETMAP_USER_AGENT,
                'Accept': 'application/json',
            },
        )
        payload = _read_public_map_json(
            request,
            timeout=INDIA_PLACES_TIMEOUT_SECONDS,
        )
        if isinstance(payload, list):
            seen = set()
            for item in payload:
                parsed = _nominatim_autocomplete_result(item)
                if parsed is None:
                    continue
                key = (
                    parsed['label'].casefold(),
                    parsed['lat'],
                    parsed['lon'],
                )
                if key in seen:
                    continue
                seen.add(key)
                results.append(parsed)
    except Exception:
        results = []
    if results:
        cache.set(cache_key, results, timeout=INDIA_PLACES_CACHE_TIMEOUT)
    return results


def _display_place_text(value):
    text = _first_text(value)
    if not text or not any(char.isalpha() for char in text):
        return text
    if len(text) == 2 and text.isupper():
        return text
    return re.sub(
        r"[A-Za-z]+(?:['’][A-Za-z]+)?",
        lambda match: (
            match.group(0)[0].upper() + match.group(0)[1:].lower()
        ),
        text,
    )


def _resolved_location_payload(
    *,
    area,
    taluka='',
    district='',
    state='',
    pincode='',
    label='',
):
    clean_pincode = _extract_pincode(pincode) or str(pincode or '').strip()
    clean_area = _display_place_text(
        _first_text(area, taluka, district, state, clean_pincode)
    )
    clean_taluka = _display_place_text(taluka)
    clean_district = _display_place_text(district)
    clean_state = _display_place_text(state)
    clean_label = _first_text(label)
    if not clean_label:
        clean_label = ', '.join(
            _location_parts(
                clean_area,
                clean_taluka,
                clean_district,
                clean_state,
            )
        )
    return {
        'label': clean_label,
        'area': clean_area,
        'taluka': clean_taluka,
        'district': clean_district,
        'state': clean_state,
        'pincode': clean_pincode,
    }


def _known_place_records():
    records = []
    seen = set()

    def add_record(record):
        key = tuple(
            _normalize_match_text(record.get(field))
            for field in ('city', 'taluka', 'district', 'state')
        )
        if not any(key) or key in seen:
            return
        seen.add(key)
        records.append(record)

    for fallback in PINCODE_PREFIX_FALLBACKS.values():
        add_record(
            {
                'city': _first_text(fallback.get('area')),
                'taluka': _first_text(fallback.get('taluka')),
                'district': _first_text(fallback.get('district')),
                'state': _first_text(fallback.get('state')),
            }
        )
    for record in clinic_catalog.catalog_place_records():
        add_record(dict(record))
    placements = (
        ClinicWorkspace.objects.filter(
            is_active=True,
            doctor__is_active=True,
            doctor__verification_status=REQUIRED_VERIFICATION_STATUS,
        )
        .values_list(
            'city',
            'taluka',
            'district',
            'state',
            'doctor__clinic_city',
        )
        .distinct()
    )
    for city, taluka, district, state, clinic_city in placements:
        add_record(
            {
                'city': _first_text(city, clinic_city),
                'taluka': _first_text(taluka),
                'district': _first_text(district),
                'state': _first_text(state),
            }
        )
    return records


def _known_place_rank(normalized_query, record):
    best_rank = None
    for field, exact_rank, fuzzy_rank in (
        ('city', 0, 1),
        ('taluka', 2, 3),
        ('district', 4, 5),
        ('state', 6, None),
    ):
        stored = _normalize_match_text(record.get(field))
        if not stored:
            continue
        if normalized_query == stored:
            rank = exact_rank
        elif fuzzy_rank is not None and _location_filter_matches(
            normalized_query,
            stored,
        ):
            rank = fuzzy_rank
        else:
            continue
        if best_rank is None or rank < best_rank:
            best_rank = rank
    return best_rank


def _resolve_known_place_location(query, *, structured=None):
    structured = structured or {}
    raw_query = _first_text(query)
    normalized_query = _normalize_match_text(raw_query)
    if not normalized_query:
        return None
    alias = PLACE_ALIASES.get(normalized_query)
    match_query = _normalize_match_text(alias or normalized_query)
    best_record = None
    best_rank = None
    for record in _known_place_records():
        rank = _known_place_rank(match_query, record)
        if rank is None:
            continue
        if best_rank is None or rank < best_rank:
            best_record = record
            best_rank = rank
            if rank == 0:
                break
    if best_record is None:
        return None
    display_area = _display_place_text(alias or raw_query)
    state = _display_place_text(best_record.get('state'))
    district = (
        '' if best_rank >= 6 else _display_place_text(best_record.get('district'))
    )
    taluka = (
        '' if best_rank >= 4 else _display_place_text(best_record.get('taluka'))
    )
    return _resolved_location_payload(
        area=display_area,
        taluka=taluka,
        district=district,
        state=state,
        pincode=_extract_pincode(structured.get('pincode')),
    )


def _known_place_autocomplete_results(query):
    raw_query = _first_text(query)
    normalized_query = _normalize_match_text(raw_query)
    if len(normalized_query) < 3:
        return []
    alias = PLACE_ALIASES.get(normalized_query)
    match_query = _normalize_match_text(alias or normalized_query)
    ranked = []
    for record in _known_place_records():
        rank = _known_place_rank(match_query, record)
        if rank is None:
            continue
        ranked.append((rank, record))
    ranked.sort(
        key=lambda item: (
            item[0],
            _normalize_match_text(item[1].get('city')),
        )
    )
    results = []
    seen = set()
    for rank, record in ranked:
        city = _display_place_text(record.get('city'))
        taluka = _display_place_text(record.get('taluka'))
        district = _display_place_text(record.get('district'))
        state = _display_place_text(record.get('state'))
        if rank >= 6:
            locality = _display_place_text(alias or raw_query)
            taluka = ''
            district = ''
        elif rank >= 4:
            locality = _display_place_text(alias or raw_query)
            taluka = ''
        else:
            locality = city
        label = ', '.join(
            _location_parts(locality, taluka, district, state, 'India')
        )
        if not label:
            continue
        key = (label.casefold(), locality.casefold(), state.casefold())
        if key in seen:
            continue
        seen.add(key)
        results.append(
            {
                'label': label,
                'locality': locality,
                'taluka': taluka,
                'district': district,
                'state': state,
                'lat': None,
                'lon': None,
            }
        )
        if len(results) >= INDIA_PLACES_LIMIT:
            break
    return results


def _resolve_pincode_location(pincode, *, structured=None):
    structured = structured or {}
    clean_pincode = _extract_pincode(pincode) or str(pincode or '').strip()
    results = (
        _fetch_postal_places(clean_pincode)
        if re.fullmatch(r'\d{6}', clean_pincode)
        else []
    )
    first = results[0] if results else {}
    fallback = _pincode_prefix_fallback(clean_pincode)
    area = _display_place_text(
        _first_text(
            first.get('locality'),
            fallback.get('area'),
            structured.get('city'),
            structured.get('taluka'),
            clean_pincode,
        )
    )
    taluka = _display_place_text(
        _first_text(
            first.get('taluka'),
            fallback.get('taluka'),
            structured.get('taluka'),
        )
    )
    district = _display_place_text(
        _first_text(
            first.get('district'),
            fallback.get('district'),
            structured.get('district'),
        )
    )
    state = _display_place_text(
        _first_text(
            first.get('state'),
            fallback.get('state'),
            structured.get('state'),
        )
    )
    if first or fallback:
        label = ', '.join(_location_parts(area, taluka, district, state))
        if clean_pincode and area != clean_pincode:
            label = f'{label} - {clean_pincode}' if label else f'PIN {clean_pincode}, India'
        elif state and clean_pincode:
            label = f'PIN {clean_pincode}, {state}'
        else:
            label = _first_text(label, f'PIN {clean_pincode}, India')
    else:
        area = clean_pincode
        label = (
            f'PIN {clean_pincode}, India'
            if clean_pincode
            else _first_text(area, 'India')
        )
    return _resolved_location_payload(
        area=area,
        taluka=taluka,
        district=district,
        state=state,
        pincode=clean_pincode,
        label=label,
    )


def _resolve_nominatim_location(query, *, structured=None):
    structured = structured or {}
    normalized_query = ' '.join(str(query or '').casefold().split())
    cache_key = (
        'india-directory:resolve:' + quote_plus(normalized_query)
    )
    cached = cache.get(cache_key)
    if isinstance(cached, dict):
        location = cached.get('location')
        coordinates = _valid_coordinates(
            cached.get('lat'),
            cached.get('lon'),
        )
        if isinstance(location, dict):
            return location, coordinates

    params = {
        'format': 'json',
        'addressdetails': 1,
        'countrycodes': 'in',
        'limit': 1,
        'q': query,
    }
    url = f'{OPENSTREETMAP_SEARCH_URL}?{urlencode(params)}'
    try:
        request = urllib.request.Request(
            url,
            headers={
                'User-Agent': OPENSTREETMAP_USER_AGENT,
                'Accept': 'application/json',
            },
        )
        payload = _read_public_map_json(
            request,
            timeout=INDIA_PLACES_TIMEOUT_SECONDS,
        )
        if isinstance(payload, list) and payload:
            first = payload[0] if isinstance(payload[0], dict) else {}
            parsed = _nominatim_autocomplete_result(first)
            if parsed is not None:
                address = _as_dict(first.get('address'))
                area = _first_text(
                    parsed.get('locality'),
                    parsed.get('taluka'),
                    parsed.get('district'),
                    structured.get('city'),
                    query,
                )
                location = _resolved_location_payload(
                    area=area,
                    taluka=_first_text(
                        parsed.get('taluka'),
                        structured.get('taluka'),
                    ),
                    district=_first_text(
                        parsed.get('district'),
                        structured.get('district'),
                    ),
                    state=_first_text(
                        parsed.get('state'),
                        structured.get('state'),
                    ),
                    pincode=_first_text(
                        _extract_pincode(address.get('postcode')),
                        _extract_pincode(structured.get('pincode')),
                    ),
                    label=parsed.get('label'),
                )
                coordinates = _valid_coordinates(
                    parsed.get('lat'),
                    parsed.get('lon'),
                )
                cache.set(
                    cache_key,
                    {
                        'location': location,
                        'lat': coordinates[0] if coordinates else None,
                        'lon': coordinates[1] if coordinates else None,
                    },
                    timeout=DIRECTORY_RESOLUTION_CACHE_TIMEOUT,
                )
                return location, coordinates
    except Exception:
        pass

    area = _first_text(
        query,
        structured.get('city'),
        structured.get('taluka'),
        structured.get('district'),
        structured.get('state'),
    )
    location = _resolved_location_payload(
        area=area,
        taluka=structured.get('taluka'),
        district=structured.get('district'),
        state=structured.get('state'),
        pincode=_extract_pincode(structured.get('pincode')),
    )
    return location, None


def _postal_coordinates(pincode):
    for result in _fetch_postal_places(pincode):
        coordinates = _valid_coordinates(
            result.get('lat'),
            result.get('lon'),
        )
        if coordinates is not None:
            return coordinates
    return None


def _resolve_location_query(query, *, structured=None):
    pincode = _extract_pincode(query)
    if pincode:
        return (
            _resolve_pincode_location(pincode, structured=structured),
            _postal_coordinates(pincode),
        )
    known_location = _resolve_known_place_location(
        query,
        structured=structured,
    )
    if known_location is not None:
        return known_location, None
    return _resolve_nominatim_location(query, structured=structured)


def _resolve_structured_location(
    *,
    state,
    district,
    taluka,
    city,
    pincode='',
):
    pincode = _extract_pincode(pincode)
    if pincode:
        return _resolve_pincode_location(
            pincode,
            structured={
                'state': state,
                'district': district,
                'taluka': taluka,
                'city': city,
            },
        )
    if city and not (state or district or taluka):
        known_location = _resolve_known_place_location(city)
        if known_location is not None:
            return known_location
    area = _first_text(city, taluka, district, state)
    if not area:
        return None
    return _resolved_location_payload(
        area=area,
        taluka=taluka,
        district=district,
        state=state,
        pincode='',
    )


def _google_maps_link_host(url):
    try:
        parsed = urlparse(str(url or '').strip())
        if parsed.scheme not in {'http', 'https'}:
            return '', None
        host = (parsed.hostname or '').strip().lower()
    except ValueError:
        return '', None
    return host, parsed


def _is_allowed_google_maps_link(url):
    host, parsed = _google_maps_link_host(url)
    if not host or parsed is None:
        return False
    if host in GOOGLE_MAPS_SHORT_LINK_HOSTS:
        return True
    if host not in GOOGLE_MAPS_ALLOWED_HOSTS:
        return False
    path = (parsed.path or '').lower()
    return path.startswith('/maps') or (
        host.startswith('maps.') and bool(parsed.query)
    )


def _resolve_google_maps_short_link(url):
    host, _ = _google_maps_link_host(url)
    if host not in GOOGLE_MAPS_SHORT_LINK_HOSTS:
        return url
    try:
        request = urllib.request.Request(
            url,
            headers={
                'User-Agent': OPENSTREETMAP_USER_AGENT,
                'Accept': 'text/html,application/xhtml+xml',
            },
        )
        response = urllib.request.urlopen(
            request,
            timeout=GOOGLE_MAPS_LINK_TIMEOUT_SECONDS,
        )
        try:
            final_url = str(response.geturl() or '').strip()
        finally:
            close = getattr(response, 'close', None)
            if callable(close):
                close()
    except Exception as exc:
        raise ValueError('Could not open this Google Maps link.') from exc
    if not _is_allowed_google_maps_link(final_url):
        raise ValueError('Only Google Maps links are supported.')
    return final_url


def _split_google_maps_place_text(value):
    cleaned = _normalize_directory_text(
        unquote_plus(str(value or '')).replace('\u00b7', ' ')
    )
    segments = [
        segment.strip(' ,;')
        for segment in cleaned.split(',')
        if segment.strip(' ,;')
    ]
    if not segments:
        return '', ''
    return segments[0][:255], ', '.join(segments[1:])[:1000]


def _parse_google_maps_link(url):
    result = {
        'name': '',
        'address': '',
        'place_id': '',
        'lat': None,
        'lng': None,
    }
    _, parsed = _google_maps_link_host(url)
    if parsed is None:
        return result
    path = parsed.path or ''
    query_values = parse_qs(parsed.query or '', keep_blank_values=True)
    place_text = ''
    place_match = re.search(r'/maps/place/([^/]+)', path)
    if place_match:
        place_text = place_match.group(1)
    else:
        search_match = re.search(r'/maps/search/([^/]+)', path)
        if search_match:
            candidate = unquote_plus(search_match.group(1)).strip()
            if candidate and candidate.casefold() not in {'search', 'maps'}:
                place_text = candidate
        if not place_text:
            for key in ('q', 'query'):
                candidate = next(
                    (
                        value.strip()
                        for value in query_values.get(key, [])
                        if value.strip()
                    ),
                    '',
                )
                if candidate:
                    place_text = candidate
                    break
    if place_text:
        name, address = _split_google_maps_place_text(place_text)
        result['name'] = name
        result['address'] = address

    place_id = ''
    for key in ('query_place_id', 'place_id'):
        candidate = next(
            (
                value.strip()
                for value in query_values.get(key, [])
                if value.strip()
            ),
            '',
        )
        if candidate:
            place_id = candidate
            break
    if not place_id:
        decoded_for_place_id = unquote_plus(str(url or ''))
        match = re.search(
            r'(?:place_id:|place_id=)([A-Za-z0-9_-]{10,500})',
            decoded_for_place_id,
        )
        if match:
            place_id = match.group(1)
    if re.fullmatch(r'[A-Za-z0-9_-]{10,500}', place_id):
        result['place_id'] = place_id

    decoded_url = unquote_plus(str(url or ''))
    coords_match = re.search(
        r'!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)',
        decoded_url,
    )
    if coords_match is None:
        coords_match = re.search(
            r'/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)',
            decoded_url,
        )
    if coords_match:
        coordinates = _valid_coordinates(
            coords_match.group(1),
            coords_match.group(2),
        )
        if coordinates is not None:
            result['lat'], result['lng'] = coordinates
    return result


def _infer_directory_location_fields(
    *,
    text,
    city='',
    taluka='',
    district='',
    state='',
    pincode='',
):
    source_text = _normalize_directory_text(text)
    fields = {
        'city': _normalize_directory_text(city),
        'taluka': _normalize_directory_text(taluka),
        'district': _normalize_directory_text(district),
        'state': _normalize_directory_text(state),
        'pincode': (
            _extract_pincode(pincode)
            or _extract_postal_code_from_text(pincode)
            or _extract_postal_code_from_text(source_text)
        ),
    }
    fallback = (
        _pincode_prefix_fallback(fields['pincode'])
        if fields['pincode']
        else {}
    )
    fallback_fields = {
        'city': fallback.get('area'),
        'taluka': fallback.get('taluka'),
        'district': fallback.get('district'),
        'state': fallback.get('state'),
    }
    for key in ('city', 'taluka', 'district', 'state'):
        if not fields[key]:
            fields[key] = _first_text(fallback_fields.get(key))
    normalized_source = _normalize_match_text(source_text)
    if normalized_source:
        padded_source = f' {normalized_source} '
        for record in _known_place_records():
            for key in ('city', 'district', 'state', 'taluka'):
                if fields[key]:
                    continue
                stored = _first_text(record.get(key))
                normalized_stored = _normalize_match_text(stored)
                if normalized_stored and f' {normalized_stored} ' in padded_source:
                    fields[key] = stored
    return fields


def _request_data_text(data, *keys):
    for key in keys:
        value = data.get(key)
        if isinstance(value, str):
            cleaned = _normalize_directory_text(value)
            if cleaned:
                return cleaned
    return ''


def _saved_google_maps_external_id(
    *,
    place_id,
    name,
    address,
    location,
    lat,
    lng,
):
    if place_id:
        return f'google-places-{place_id}'[:120]
    identity = '|'.join(
        (
            name.casefold(),
            address.casefold(),
            location['city'].casefold(),
            location['district'].casefold(),
            location['state'].casefold(),
            str(lat or ''),
            str(lng or ''),
        )
    )
    digest = hashlib.sha256(identity.encode('utf-8')).hexdigest()[:24]
    return f'google-maps-link-{digest}'


class IndiaPlacesView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        query = (request.query_params.get('q') or '').strip()
        if not query:
            return Response([])
        pincode = _extract_pincode(query)
        if pincode:
            return Response(_fetch_postal_places(pincode))
        places = _fetch_nominatim_places(query)
        if not places:
            places = _known_place_autocomplete_results(query)
        return Response(places)


class IndiaDirectoryView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        state = _directory_filter_value(request.query_params.get('state'))
        district = _directory_filter_value(
            request.query_params.get('district')
        )
        taluka = _directory_filter_value(
            request.query_params.get('taluka')
            or request.query_params.get('taluk')
        )
        city_value = request.query_params.get('city')
        if not _directory_filter_value(city_value):
            city_value = (
                request.query_params.get('locality')
                or request.query_params.get('village')
            )
        city = _directory_filter_value(city_value)
        pincode_param = (
            request.query_params.get('pincode') or ''
        ).strip()
        location_param = (
            request.query_params.get('location') or ''
        ).strip()
        q_param = (request.query_params.get('q') or '').strip()
        search_param = (request.query_params.get('search') or '').strip()
        lat = request.query_params.get('lat')
        lon = request.query_params.get('lon')

        city_pincode = _extract_pincode(city)
        if city_pincode and not _extract_pincode(pincode_param):
            pincode_param = city_pincode
            city = ''
        search_pincode = _extract_pincode(search_param)
        if search_pincode and not (location_param or pincode_param):
            q_param = q_param or search_pincode
            search_param = ''

        broad_location_requested = bool(
            (location_param and _is_broad_location_query(location_param))
            or (
                not location_param
                and not pincode_param
                and not search_param
                and q_param
                and _is_broad_location_query(q_param)
            )
        )
        if broad_location_requested:
            state = ''
            district = ''
            taluka = ''
            city = ''
            location_param = ''
            pincode_param = ''
            q_param = ''
            lat = None
            lon = None

        structured = {
            'state': state,
            'district': district,
            'taluka': taluka,
            'city': city,
            'pincode': _extract_pincode(pincode_param),
        }
        explicit_location_query = location_param or pincode_param
        q_location_candidate = bool(
            not explicit_location_query and q_param and not search_param
        )
        q_known_location = None
        if q_location_candidate and not _extract_pincode(q_param):
            q_known_location = _resolve_known_place_location(
                q_param,
                structured=structured,
            )
        q_is_location = bool(
            q_location_candidate
            and not _is_clinical_search_text(q_param)
            and (
                _extract_pincode(q_param)
                or q_known_location is not None
            )
        )
        doctor_search_raw = (
            '' if q_is_location else (search_param or q_param)
        )
        raw_search_tokens = [
            token.strip('.,;:()[]{}')
            for token in re.split(r'\s+', doctor_search_raw.casefold())
            if token.strip('.,;:()[]{}')
        ]
        meaningful_search_tokens = [
            token for token in raw_search_tokens
            if token not in {
                'clinic', 'clinics', 'nearby', 'near', 'me', 'doctor', 'doctors',
                'hospital', 'hospitals', 'in', 'my', 'area', 'location',
            }
        ]
        search_tokens = [
            token for token in (meaningful_search_tokens or raw_search_tokens)
            if not re.fullmatch(r'\d{6}', token)
        ] or (meaningful_search_tokens or raw_search_tokens)
        filtered_search = ' '.join(search_tokens).strip()
        system = request.query_params.get('system')

        verified_clinics = []
        if filtered_search:
            verified_clinics = _india_directory_verified_clinics(
                state='',
                district='',
                taluka='',
                city='',
                system=system,
                search=filtered_search,
                local_city=city,
            )

        resolved_location = None
        resolved_coordinates = None
        q_used_as_map_location = bool(
            q_location_candidate
            and not verified_clinics
            and not _is_clinical_search_text(q_param)
        )

        if explicit_location_query:
            resolved_location, resolved_coordinates = _resolve_location_query(
                explicit_location_query,
                structured=structured,
            )
        elif q_is_location:
            if q_known_location is not None:
                resolved_location = q_known_location
            else:
                resolved_location, resolved_coordinates = _resolve_location_query(
                    q_param,
                    structured=structured,
                )
        elif q_used_as_map_location:
            resolved_location, resolved_coordinates = _resolve_location_query(
                q_param,
                structured=structured,
            )
        else:
            resolved_location = _resolve_structured_location(
                state=state,
                district=district,
                taluka=taluka,
                city=city,
                pincode=pincode_param,
            )

        filter_state = ''
        filter_district = ''
        filter_taluka = ''
        filter_city = ''
        filter_pincode = ''
        if explicit_location_query or q_used_as_map_location:
            if resolved_location:
                filter_state = resolved_location['state']
                filter_district = resolved_location['district']
                filter_taluka = resolved_location['taluka']
                filter_city = resolved_location['area']
                filter_pincode = resolved_location['pincode']
            else:
                filter_state = state
                filter_district = district
                filter_taluka = taluka
                filter_city = city
        else:
            resolved_state = (
                resolved_location['state'] if resolved_location else state
            )
            resolved_district = (
                resolved_location['district'] if resolved_location else district
            )
            resolved_taluka = (
                resolved_location['taluka'] if resolved_location else taluka
            )
            filter_state = resolved_state
            filter_district = resolved_district
            filter_taluka = resolved_taluka
            filter_city = city
            filter_pincode = (
                resolved_location['pincode'] if resolved_location else ''
            )

        if explicit_location_query or q_used_as_map_location:
            fetch_lat, fetch_lon = (
                resolved_coordinates
                if resolved_coordinates is not None
                else (None, None)
            )
        else:
            direct_coordinates = _valid_coordinates(lat, lon)
            if direct_coordinates is not None:
                fetch_lat, fetch_lon = direct_coordinates
            elif resolved_coordinates is not None:
                fetch_lat, fetch_lon = resolved_coordinates
            else:
                fetch_lat, fetch_lon = None, None

        should_filter_verified_by_location = (
            not filtered_search
            or (
                q_used_as_map_location
                and resolved_location is not None
            )
        )
        if should_filter_verified_by_location:
            verified_clinics = _india_directory_verified_clinics(
                state=filter_state,
                district=filter_district,
                taluka=filter_taluka,
                city=filter_city,
                system=system,
                search='',
            )

        public_map_raw = _fetch_public_map_clinics(
            state=filter_state,
            district=filter_district,
            taluka=filter_taluka,
            city=filter_city,
            pincode=filter_pincode,
            lat=fetch_lat,
            lon=fetch_lon,
        )
        public_search = '' if q_used_as_map_location else filtered_search
        catalog_items = []
        osm_items = []
        for item in public_map_raw:
            if _public_map_matches_verified(item, verified_clinics):
                continue
            if not clinic_catalog.clinic_matches_directory_filters(
                item,
                search=public_search,
                system=system,
            ):
                continue
            if item.get('source') == 'catalog':
                catalog_items.append(item)
            else:
                osm_items.append(item)

        if public_search and not catalog_items:
            for item in clinic_catalog.search_catalog_clinics(
                search=public_search,
                system=system,
            ):
                if _public_map_matches_verified(item, verified_clinics):
                    continue
                catalog_items.append(item)

        imported_items = []
        imported_records = _india_directory_imported_clinics(
            state=filter_state,
            district=filter_district,
            taluka=filter_taluka,
            city=filter_city,
            pincode=filter_pincode,
            search=public_search,
            system=system,
        )
        if public_search and not imported_records:
            imported_records = _india_directory_imported_clinics(
                state='',
                district='',
                taluka='',
                city='',
                pincode='',
                search=public_search,
                system=system,
            )
        for record in imported_records:
            item = _format_imported_directory_clinic(record)
            if _public_map_matches_verified(item, verified_clinics):
                continue
            if any(
                _public_map_matches_verified(item, [catalog_item])
                for catalog_item in catalog_items
            ):
                continue
            imported_items.append(item)

        typed_query = (
            ''
            if q_is_location or q_used_as_map_location
            else _normalize_directory_text(search_param or q_param)
        )
        exact_location_text = _directory_exact_location_text(
            explicit_location=explicit_location_query,
            structured={
                'city': city,
                'taluka': taluka,
                'district': district,
                'state': state,
                'pincode': structured.get('pincode') or pincode_param,
            },
        )

        google_places_items = []
        if typed_query:
            google_places_items = _fetch_google_places_clinics(
                query=doctor_search_raw or typed_query,
                location=exact_location_text,
                state=filter_state,
                district=filter_district,
                taluka=filter_taluka,
                city=filter_city,
                pincode=filter_pincode,
            )
            if google_places_items:
                existing_items = [*catalog_items, *imported_items]
                filtered_places = []
                for item in google_places_items:
                    if not clinic_catalog.clinic_matches_directory_filters(
                        item,
                        system=system,
                    ):
                        continue
                    if _public_map_matches_verified(item, verified_clinics):
                        continue
                    if any(
                        _public_map_matches_verified(item, [existing_item])
                        for existing_item in (*existing_items, *filtered_places)
                    ):
                        continue
                    filtered_places.append(item)
                google_places_items = filtered_places

        public_map_clinics = [
            *catalog_items,
            *imported_items,
            *google_places_items,
        ]
        existing_public_items = [
            *catalog_items,
            *imported_items,
            *google_places_items,
        ]
        for item in osm_items:
            if any(
                _public_map_matches_verified(item, [existing_item])
                for existing_item in existing_public_items
            ):
                continue
            public_map_clinics.append(item)
        exact_google_maps_search_url = (
            build_exact_google_maps_search_url(
                typed_query,
                exact_location_text,
            )
            if typed_query
            else None
        )
        return Response(
            {
                'resolved_location': resolved_location,
                'verified_clinics': verified_clinics,
                'public_map_clinics': public_map_clinics,
                'exact_google_maps_search_url': exact_google_maps_search_url,
            }
        )


class IndiaDirectorySuggestClinicView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        raw_url = _request_data_text(data, 'google_maps_url', 'url')
        if not raw_url:
            return Response(
                {'detail': 'Paste a Google Maps link.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if '://' not in raw_url:
            raw_url = f'https://{raw_url}'
        if len(raw_url) > 2000 or not _is_allowed_google_maps_link(raw_url):
            return Response(
                {'detail': 'Only Google Maps links are supported.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            final_url = _resolve_google_maps_short_link(raw_url)
            parsed = _parse_google_maps_link(final_url)
        except ValueError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not (
            parsed['name']
            or parsed['place_id']
            or parsed['lat'] is not None
        ):
            return Response(
                {
                    'detail': (
                        'Paste a specific clinic Google Maps link, '
                        'not a general maps page.'
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        override_name = _request_data_text(data, 'clinic_name', 'name')
        name = (override_name or parsed['name'])[:255]
        if not name:
            return Response(
                {
                    'detail': (
                        'Clinic name could not be read from this link. '
                        'Add the clinic name and try again.'
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        override_address = _request_data_text(data, 'address')[:1000]
        parsed_address = parsed['address']
        location_source_text = (
            ' '.join(
                part
                for part in (override_address, parsed_address)
                if part
            )
            or parsed['name']
        )
        override_pincode = (
            _extract_pincode(_request_data_text(data, 'pincode'))
            or _extract_postal_code_from_text(
                _request_data_text(data, 'pincode')
            )
        )
        location = _infer_directory_location_fields(
            text=location_source_text,
            city=_request_data_text(data, 'city', 'locality'),
            taluka=_request_data_text(data, 'taluka', 'taluk'),
            district=_request_data_text(data, 'district'),
            state=_request_data_text(data, 'state'),
            pincode=(
                override_pincode
                or _extract_postal_code_from_text(parsed_address)
            ),
        )
        address = override_address or parsed_address
        if not address:
            address = ', '.join(
                _location_parts(
                    location['taluka'],
                    location['city'],
                    location['district'],
                    location['state'],
                    location['pincode'],
                )
            )
        latitude = parsed['lat']
        longitude = parsed['lng']
        place_id = parsed['place_id']
        if place_id:
            maps_url = (
                f'{GOOGLE_MAPS_SEARCH_URL}{quote_plus(name)}'
                f'&query_place_id={quote_plus(place_id)}'
            )
        elif latitude is not None and longitude is not None:
            maps_url = f'{GOOGLE_MAPS_SEARCH_URL}{latitude},{longitude}'
        else:
            maps_url = build_exact_google_maps_search_url(
                name,
                _directory_exact_location_text(
                    explicit_location='',
                    structured=location,
                ),
            )
        specialty, medical_system = _classify_google_place(name)
        external_id = _saved_google_maps_external_id(
            place_id=place_id,
            name=name,
            address=address,
            location=location,
            lat=latitude,
            lng=longitude,
        )
        record, created = PublicClinicDirectory.objects.update_or_create(
            external_id=external_id,
            defaults={
                'name': name,
                'specialty': specialty[:120],
                'medical_system': medical_system[:50],
                'address': address[:1000],
                'city': location['city'][:120],
                'taluka': location['taluka'][:120],
                'district': location['district'][:120],
                'state': location['state'][:120],
                'pincode': location['pincode'][:12],
                'latitude': latitude,
                'longitude': longitude,
                'google_maps_url': maps_url[:500],
                'source': GOOGLE_MAPS_SUGGESTION_SOURCE,
            },
        )
        return Response(
            {
                'clinic': _format_imported_directory_clinic(record),
                'created': created,
            },
            status=(
                status.HTTP_201_CREATED
                if created
                else status.HTTP_200_OK
            ),
        )


class DoctorListView(APIView):
    def get(self, request):
        doctors = list_doctors(
            medical_system=request.query_params.get('medical_system'),
            specialty=request.query_params.get('specialty'),
            search=request.query_params.get('search'),
        )
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(doctors, request)
        if page is not None:
            return paginator.get_paginated_response(
                DoctorProfileSerializer(page, many=True).data
            )
        return Response(DoctorProfileSerializer(doctors, many=True).data)


class PatientTimelineView(APIView):
    permission_classes = [IsDoctorActor, HasActivePatientConsent]

    def get(self, request, patient_id):
        timeline = get_consent_protected_timeline(
            patient_id,
            request.demo_actor['profile_id'],
        )
        if timeline is None:
            return Response({'detail': 'Patient not found'}, status=404)
        return Response(timeline)


def _verified_doctor(request):
    doctor = get_doctor(request.demo_actor.get('profile_id'))
    if (
        doctor is None
        or not doctor.is_active
        or doctor.verification_status != REQUIRED_VERIFICATION_STATUS
    ):
        raise PermissionDenied('Verified active doctor profile is required')
    return doctor


class MyPatientDirectoryView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request):
        doctor = _verified_doctor(request)
        search = request.query_params.get('q', '')
        return Response(
            {
                'success': True,
                'patients': get_doctor_patients(doctor, search),
            },
            status=status.HTTP_200_OK,
        )


class MyPatientRecordsView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request, patient_id):
        doctor = _verified_doctor(request)
        try:
            patient_uuid = UUID(str(patient_id))
        except (TypeError, ValueError):
            return Response(
                {'detail': 'patient_id must be a valid UUID'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        records = get_doctor_patient_records(doctor, patient_uuid)
        if records is None:
            return Response(
                {'detail': 'Patient not found in your clinical directory'},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(records, status=status.HTTP_200_OK)


def _active_staff(request):
    email = request.demo_actor.get('email') or ''
    staff = (
        ClinicStaff.objects.select_related('user', 'clinic_workspace', 'clinic_workspace__doctor')
        .filter(
            user__email__iexact=email,
            is_active=True,
            user__is_active=True,
            clinic_workspace__is_active=True,
        )
        .first()
    )
    if staff is None:
        raise PermissionDenied('Active clinic receptionist profile is required')
    return staff


def _doctor_workspace(doctor):
    workspace = (
        ClinicWorkspace.objects.select_related('doctor')
        .prefetch_related('staff')
        .filter(doctor=doctor)
        .first()
    )
    if workspace is None:
        workspace = ClinicWorkspace.objects.create(
            doctor=doctor,
            clinic_name=f'{doctor.full_name} Clinic',
            city=doctor.clinic_city,
            consultation_fee=int(doctor.consultation_fee or 300),
        )
        workspace = (
            ClinicWorkspace.objects.select_related('doctor')
            .prefetch_related('staff')
            .get(pk=workspace.pk)
        )
    return workspace


STAFF_EMAIL_DOMAIN = 'staff.gravix.local'


def _staff_platform_email(phone):
    return f'staff.{phone}@{STAFF_EMAIL_DOMAIN}'


def _generate_invite_code():
    for _ in range(100):
        code = f'GRX-{secrets.randbelow(10000):04d}'
        if (
            not StaffInvite.objects.filter(invite_code=code).exists()
            and not ClinicStaff.objects.filter(invite_code=code).exists()
        ):
            return code
    raise RuntimeError('Unable to allocate a unique clinic invite code')


def _closing_time_value(value):
    return value or datetime_time(21, 0)


def _closing_time_label(value):
    if not value:
        return ''
    return value.strftime('%I:%M %p').lstrip('0')


def _formatted_closing_time(value):
    return value.strftime('%H:%M') if value else ''


def _doctor_phone(doctor):
    normalized = normalize_indian_mobile(doctor.phone_number)
    if normalized:
        return normalized
    linked_user = (
        PlatformUser.objects.filter(role='DOCTOR', linked_doctor=doctor)
        .exclude(phone_number__isnull=True)
        .exclude(phone_number='')
        .order_by('created_at')
        .first()
    )
    if linked_user is not None:
        return normalize_indian_mobile(linked_user.phone_number) or ''
    return ''


def _closing_summary_payload(workspace, staff=None):
    doctor = workspace.doctor
    today = timezone.localdate()
    slots = ConsultationSlot.objects.filter(
        doctor=doctor,
        slot_time__date=today,
    )
    paid_slots = slots.filter(payment_status__in=PAID_PAYMENT_STATUSES)
    cash_collected = (
        paid_slots.filter(payment_mode=ConsultationSlot.PaymentMode.CASH)
        .aggregate(total=Sum('fee_amount'))
        .get('total')
        or 0
    )
    upi_collected = (
        paid_slots.filter(payment_mode=ConsultationSlot.PaymentMode.UPI)
        .aggregate(total=Sum('fee_amount'))
        .get('total')
        or 0
    )
    collector_names = []
    for raw_name in paid_slots.order_by('paid_at', 'created_at').values_list(
        'collected_by',
        flat=True,
    ):
        name = (raw_name or '').strip()
        if name and name not in collector_names:
            collector_names.append(name)
    if not collector_names:
        if staff is not None:
            collector_names.append(staff.staff_name)
        else:
            active_staff = (
                ClinicStaff.objects.filter(
                    clinic_workspace=workspace,
                    is_active=True,
                )
                .order_by('created_at')
                .first()
            )
            if active_staff is not None:
                collector_names.append(active_staff.staff_name)

    total_opd = slots.count()
    completed_count = slots.filter(
        queue_status=ConsultationSlot.QueueStatus.COMPLETED,
    ).count()
    cash_total = int(cash_collected)
    upi_total = int(upi_collected)
    grand_total = cash_total + upi_total
    date_label = today.isoformat()
    collected_by = ', '.join(collector_names)
    closing_time = _formatted_closing_time(workspace.clinic_closing_time)
    closing_time_display = _closing_time_label(workspace.clinic_closing_time)
    summary_lines = [
        f'{workspace.clinic_name} - Daily Closing Summary',
        f'Date: {date_label}',
        f'Total OPD: {total_opd} | Completed: {completed_count}',
        (
            f'Online UPI: Rs {upi_total} | Cash Collected: Rs {cash_total} | '
            f'Grand Total: Rs {grand_total}'
        ),
        f'Collected By: {collected_by or "Not recorded"}',
        f'Clinic Closing Time: {closing_time_display}',
    ]
    summary_text = '\n'.join(summary_lines)
    phone = _doctor_phone(doctor)
    encoded_summary = quote(summary_text, safe='')
    whatsapp_url = (
        f'https://wa.me/91{phone}?text={encoded_summary}' if phone else ''
    )
    sms_url = f'sms:+91{phone}?body={encoded_summary}' if phone else ''
    return {
        'clinic_name': workspace.clinic_name,
        'clinic_slug': workspace.slug,
        'doctor_name': doctor.full_name,
        'doctor_phone': f'+91{phone}' if phone else '',
        'date': date_label,
        'total_opd': total_opd,
        'completed_count': completed_count,
        'paid_count': paid_slots.count(),
        'online_upi_total': upi_total,
        'cash_collected_total': cash_total,
        'grand_total': grand_total,
        'collected_by_staff_name': collected_by,
        'clinic_closing_time': closing_time,
        'clinic_closing_time_display': closing_time_display,
        'summary_text': summary_text,
        'whatsapp_url': whatsapp_url,
        'sms_url': sms_url,
    }


def _fresh_workspace(workspace_id):
    return (
        ClinicWorkspace.objects.select_related('doctor')
        .prefetch_related('staff__user')
        .get(pk=workspace_id)
    )


class ClinicPublicView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, slug):
        workspace = (
            ClinicWorkspace.objects.select_related('doctor')
            .filter(slug=slug, is_active=True, doctor__is_active=True)
            .first()
        )
        if workspace is None:
            return Response(
                {'detail': 'Clinic not found'},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(ClinicPublicSerializer(workspace).data)


class MyClinicWorkspaceView(APIView):
    @transaction.atomic
    def get(self, request):
        role = request.demo_actor.get('role')
        if role == 'DOCTOR':
            workspace = _doctor_workspace(_verified_doctor(request))
        elif role == 'RECEPTIONIST':
            workspace = _active_staff(request).clinic_workspace
        else:
            raise PermissionDenied('Clinic workspace access is not available')
        return Response(ClinicWorkspaceSerializer(workspace).data)

    @transaction.atomic
    def patch(self, request):
        if request.demo_actor.get('role') != 'DOCTOR':
            raise PermissionDenied('Only the owning doctor may edit clinic branding')
        workspace = _doctor_workspace(_verified_doctor(request))
        serializer = ClinicWorkspaceUpdateSerializer(
            workspace,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        workspace.refresh_from_db()
        if 'clinic_closing_time' in serializer.validated_data:
            ClinicStaff.objects.filter(
                clinic_workspace=workspace,
                is_active=True,
            ).update(clinic_closing_time=workspace.clinic_closing_time)
        record_audit_log(
            request.demo_actor.get('email') or workspace.doctor.email,
            'DOCTOR',
            'CLINIC_BRANDING_UPDATED',
            'ClinicWorkspace',
            {
                'clinic_id': str(workspace.id),
                'slug': workspace.slug,
                'fields': sorted(serializer.validated_data.keys()),
            },
        )
        return Response(
            ClinicWorkspaceSerializer(
                ClinicWorkspace.objects.select_related('doctor')
                .prefetch_related('staff')
                .get(pk=workspace.pk)
            ).data
        )


class ClinicAssetView(APIView):
    def get(self, request, asset_kind):
        if asset_kind not in {'signature', 'stamp'}:
            return Response(
                {'detail': 'Unknown clinic asset'},
                status=status.HTTP_404_NOT_FOUND,
            )
        role = request.demo_actor.get('role')
        if role == 'DOCTOR':
            workspace = _doctor_workspace(_verified_doctor(request))
        elif role == 'RECEPTIONIST':
            workspace = _active_staff(request).clinic_workspace
        else:
            raise PermissionDenied('Clinic asset access is not available')

        asset = (
            workspace.signature_file
            if asset_kind == 'signature'
            else workspace.stamp_file
        )
        mime_type = (
            workspace.signature_mime_type
            if asset_kind == 'signature'
            else workspace.stamp_mime_type
        )
        if not asset:
            return Response(
                {'detail': 'Clinic asset not uploaded'},
                status=status.HTTP_404_NOT_FOUND,
            )
        return FileResponse(
            asset.open('rb'),
            content_type=mime_type or 'application/octet-stream',
        )


def _invite_payload(invite):
    join_path = (
        f'/login?role=RECEPTIONIST&code={quote(invite.invite_code, safe="")}'
    )
    frontend_url = getattr(
        settings,
        'FRONTEND_URL',
        'http://localhost:5173',
    ).rstrip('/')
    return {
        'id': invite.id,
        'invite_code': invite.invite_code,
        'staff_name': invite.staff_name,
        'staff_phone': invite.staff_phone,
        'clinic_name': invite.clinic_workspace.clinic_name,
        'clinic_slug': invite.clinic_workspace.slug,
        'clinic_closing_time': _formatted_closing_time(
            invite.clinic_closing_time
        ),
        'clinic_closing_time_display': _closing_time_label(
            invite.clinic_closing_time
        ),
        'join_path': join_path,
        'join_url': f'{frontend_url}{join_path}',
        'is_active': invite.is_active,
        'created_at': invite.created_at.isoformat(),
    }


class StaffInviteCreateView(APIView):
    permission_classes = [IsDoctorActor]

    @transaction.atomic
    def post(self, request):
        doctor = _verified_doctor(request)
        workspace = _doctor_workspace(doctor)
        serializer = StaffInviteCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        staff_name = data['staff_name']
        staff_phone = data['staff_phone']
        closing_time = _closing_time_value(
            data.get('clinic_closing_time') or workspace.clinic_closing_time
        )

        already_active = (
            ClinicStaff.objects.filter(
                Q(staff_phone=staff_phone) | Q(user__phone_number=staff_phone),
                is_active=True,
            ).exists()
        )
        if already_active:
            return Response(
                {
                    'detail': (
                        'This mobile number already has active front-desk '
                        'access. Revoke it before inviting again.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        StaffInvite.objects.filter(
            clinic_workspace=workspace,
            staff_phone=staff_phone,
            is_active=True,
            staff__isnull=True,
        ).update(is_active=False)
        workspace.clinic_closing_time = closing_time
        workspace.save(update_fields=['clinic_closing_time', 'updated_at'])
        ClinicStaff.objects.filter(
            clinic_workspace=workspace,
            is_active=True,
        ).update(clinic_closing_time=closing_time)

        invite = StaffInvite.objects.create(
            clinic_workspace=workspace,
            doctor=doctor,
            invite_code=_generate_invite_code(),
            staff_name=staff_name,
            staff_phone=staff_phone,
            clinic_closing_time=closing_time,
        )
        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'CLINIC_STAFF_INVITE_CREATED',
            'StaffInvite',
            {
                'invite_id': invite.id,
                'invite_code': invite.invite_code,
                'staff_name': invite.staff_name,
                'staff_phone': invite.staff_phone,
                'clinic_id': str(workspace.id),
                'clinic_closing_time': _formatted_closing_time(closing_time),
            },
        )
        return Response(
            _invite_payload(invite),
            status=status.HTTP_201_CREATED,
        )


class StaffJoinView(APIView):
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request):
        serializer = StaffJoinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        invite_code = data['invite_code']
        phone = data['phone']
        password = data['password']

        invite = (
            StaffInvite.objects.select_related(
                'clinic_workspace',
                'clinic_workspace__doctor',
                'staff',
            )
            .filter(invite_code=invite_code, is_active=True)
            .first()
        )
        if (
            invite is None
            or not invite.clinic_workspace.is_active
            or not invite.doctor.is_active
        ):
            return Response(
                {'detail': 'Invalid or expired clinic invite code.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        derived_email = _staff_platform_email(phone)
        phone_user = PlatformUser.objects.filter(phone_number=phone).first()
        email_user = (
            PlatformUser.objects.filter(email__iexact=derived_email).first()
        )
        if (
            phone_user is not None
            and email_user is not None
            and phone_user.pk != email_user.pk
        ):
            return Response(
                {'detail': 'This mobile number is already registered.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = phone_user or email_user
        existing_staff = None
        created_user = False

        if user is not None:
            if user.role != PlatformUser.Role.RECEPTIONIST:
                return Response(
                    {
                        'detail': (
                            'This mobile number is already registered with '
                            'another account.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not user.check_password(password):
                return Response(
                    {'detail': 'Invalid mobile number or password.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            existing_staff = (
                ClinicStaff.objects.select_related('clinic_workspace')
                .filter(user=user)
                .first()
            )
            if (
                existing_staff is not None
                and existing_staff.clinic_workspace_id
                != invite.clinic_workspace_id
            ):
                return Response(
                    {
                        'detail': (
                            'This mobile number is already linked to another '
                            'clinic.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if invite.staff_id and (
                existing_staff is None or invite.staff_id != existing_staff.pk
            ):
                return Response(
                    {
                        'detail': (
                            'This invite code is assigned to a different '
                            'staff member.'
                        ),
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
            user.is_active = True
            if not user.phone_number:
                user.phone_number = phone
            user.save(update_fields=['is_active', 'phone_number'])
        else:
            if invite.staff_id is not None:
                return Response(
                    {'detail': 'This invite code has already been used.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            user = PlatformUser(
                email=derived_email,
                phone_number=phone,
                role=PlatformUser.Role.RECEPTIONIST,
                is_active=True,
            )
            user.set_password(password)
            user.save()
            created_user = True

        if existing_staff is None:
            existing_staff = (
                ClinicStaff.objects.select_related('clinic_workspace')
                .filter(user=user)
                .first()
            )
        if existing_staff is not None:
            staff = existing_staff
            staff.clinic_workspace = invite.clinic_workspace
            staff.staff_name = invite.staff_name
            staff.staff_phone = phone
            staff.invite_code = invite.invite_code
            staff.clinic_closing_time = invite.clinic_closing_time
            staff.desk_takeover_by_doctor = False
            staff.is_active = True
            staff.save(
                update_fields=[
                    'clinic_workspace',
                    'staff_name',
                    'staff_phone',
                    'invite_code',
                    'clinic_closing_time',
                    'desk_takeover_by_doctor',
                    'is_active',
                ]
            )
        else:
            staff = ClinicStaff.objects.create(
                user=user,
                clinic_workspace=invite.clinic_workspace,
                staff_name=invite.staff_name,
                staff_phone=phone,
                invite_code=invite.invite_code,
                clinic_closing_time=invite.clinic_closing_time,
                desk_takeover_by_doctor=False,
                is_active=True,
            )

        StaffInvite.objects.filter(staff=staff).exclude(pk=invite.pk).update(
            staff=None
        )
        invite.staff = staff
        invite.redeemed_at = timezone.now()
        invite.save(update_fields=['staff', 'redeemed_at', 'updated_at'])

        workspace = invite.clinic_workspace
        if workspace.clinic_closing_time != invite.clinic_closing_time:
            workspace.clinic_closing_time = invite.clinic_closing_time
            workspace.save(
                update_fields=['clinic_closing_time', 'updated_at']
            )

        record_audit_log(
            user.email,
            'RECEPTIONIST',
            'CLINIC_STAFF_JOINED',
            'ClinicStaff',
            {
                'staff_id': staff.id,
                'clinic_id': str(workspace.id),
                'invite_code': invite.invite_code,
                'staff_phone': phone,
                'created_user': created_user,
            },
        )

        from accounts.views import _session_payload, _set_jwt_cookie

        fresh_user = (
            PlatformUser.objects.select_related(
                'clinic_staff__clinic_workspace'
            ).get(pk=user.pk)
        )
        token = generate_jwt_token(
            fresh_user.id,
            fresh_user.email,
            fresh_user.role,
        )
        response = Response(
            _session_payload(fresh_user),
            status=(
                status.HTTP_201_CREATED
                if created_user
                else status.HTTP_200_OK
            ),
        )
        _set_jwt_cookie(response, token)
        return response


class StaffRevokeView(APIView):
    permission_classes = [IsDoctorActor]

    @transaction.atomic
    def post(self, request, staff_id):
        doctor = _verified_doctor(request)
        workspace = _doctor_workspace(doctor)
        staff = (
            ClinicStaff.objects.select_related('user')
            .filter(pk=staff_id, clinic_workspace=workspace)
            .first()
        )
        if staff is None:
            return Response(
                {'detail': 'Front-desk staff member not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        staff.is_active = False
        staff.desk_takeover_by_doctor = False
        staff.save(
            update_fields=['is_active', 'desk_takeover_by_doctor']
        )
        user = staff.user
        if user.is_active:
            user.is_active = False
            user.save(update_fields=['is_active'])
        StaffInvite.objects.filter(
            Q(clinic_workspace=workspace, invite_code=staff.invite_code)
            | Q(staff=staff)
        ).update(is_active=False)

        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'CLINIC_STAFF_REVOKED',
            'ClinicStaff',
            {
                'staff_id': staff.id,
                'staff_name': staff.staff_name,
                'staff_email': staff.user.email,
                'clinic_id': str(workspace.id),
            },
        )
        refreshed = _fresh_workspace(workspace.id)
        return Response(
            {
                'detail': 'Front-desk access revoked.',
                'staff_id': staff.id,
                'is_active': False,
                'active_staff_count': refreshed.staff.filter(
                    is_active=True
                ).count(),
                'desk_takeover_by_doctor': (
                    ClinicWorkspaceSerializer(refreshed)
                    .data['desk_takeover_by_doctor']
                ),
                'staff': ClinicStaffSerializer(staff).data,
                'workspace': ClinicWorkspaceSerializer(refreshed).data,
            }
        )


class DeskTakeoverView(APIView):
    permission_classes = [IsDoctorActor]

    @transaction.atomic
    def post(self, request):
        doctor = _verified_doctor(request)
        workspace = _doctor_workspace(doctor)
        serializer = DeskTakeoverSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)
        active_staff = list(
            ClinicStaff.objects.filter(
                clinic_workspace=workspace,
                is_active=True,
            ).order_by('created_at')
        )
        if not active_staff:
            return Response(
                {
                    'detail': (
                        'No active receptionist is linked to hand over the '
                        'desk.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        requested = serializer.validated_data.get(
            'desk_takeover_by_doctor'
        )
        if requested is None:
            currently_taken_over = all(
                member.desk_takeover_by_doctor
                for member in active_staff
            )
            target = not currently_taken_over
        else:
            target = bool(requested)
        ClinicStaff.objects.filter(
            clinic_workspace=workspace,
            is_active=True,
        ).update(desk_takeover_by_doctor=target)

        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'DESK_TAKEOVER_TOGGLED',
            'ClinicWorkspace',
            {
                'clinic_id': str(workspace.id),
                'desk_takeover_by_doctor': target,
                'active_staff_count': len(active_staff),
            },
        )
        refreshed = _fresh_workspace(workspace.id)
        return Response(
            {
                'desk_takeover_by_doctor': target,
                'active_staff_count': len(active_staff),
                'staff_name': active_staff[0].staff_name,
                'invite_code': active_staff[0].invite_code or '',
                'workspace': ClinicWorkspaceSerializer(refreshed).data,
            }
        )


class DailyClosingSummaryView(APIView):
    def _resolve(self, request):
        role = request.demo_actor.get('role')
        if role == 'DOCTOR':
            doctor = _verified_doctor(request)
            workspace = _doctor_workspace(doctor)
            return workspace, None
        if role == 'RECEPTIONIST':
            staff = _active_staff(request)
            return staff.clinic_workspace, staff
        raise PermissionDenied(
            'Daily closing summary is available to clinic staff only'
        )

    def get(self, request):
        workspace, staff = self._resolve(request)
        return Response(
            _closing_summary_payload(workspace, staff=staff)
        )

    @transaction.atomic
    def post(self, request):
        workspace, staff = self._resolve(request)
        payload = _closing_summary_payload(workspace, staff=staff)
        notification = None
        if request.demo_actor.get('role') == 'RECEPTIONIST':
            doctor = workspace.doctor
            notification = create_notification(
                role='DOCTOR',
                event_type='DAILY_CLOSING_SUMMARY',
                params={
                    'clinic_name': workspace.clinic_name,
                    'doctor_name': doctor.full_name,
                    'amount': payload['grand_total'],
                    'case_id': payload['date'],
                },
                recipient_email=doctor.email,
                recipient_profile_id=doctor.id,
                clinic_slug=workspace.slug,
                target_tab='accounts',
            )
            record_audit_log(
                request.demo_actor.get('email') or staff.user.email,
                'RECEPTIONIST',
                'DAILY_CLOSING_SUMMARY_SENT',
                'ClinicWorkspace',
                {
                    'clinic_id': str(workspace.id),
                    'doctor_id': str(doctor.id),
                    'date': payload['date'],
                    'grand_total': payload['grand_total'],
                    'notification_id': str(notification.id),
                    'staff_id': staff.id,
                },
            )
        result = dict(payload)
        result['notification_sent'] = notification is not None
        result['notification_id'] = (
            str(notification.id) if notification else ''
        )
        return Response(result)


def _hospital_for_md(request, hospital_id):
    doctor = _verified_doctor(request)
    hospital = get_object_or_404(
        HospitalOrganization.objects.select_related('md_doctor'),
        pk=hospital_id,
    )
    if hospital.md_doctor_id != doctor.id:
        raise PermissionDenied('Only the Hospital MD can manage this hospital')
    return doctor, hospital


def _hospital_membership_queryset():
    return HospitalAssociateMembership.objects.select_related(
        'hospital',
        'hospital__md_doctor',
        'doctor',
    )


def _hospital_organization_queryset():
    from django.db.models import Prefetch

    return HospitalOrganization.objects.select_related('md_doctor').prefetch_related(
        Prefetch(
            'associate_memberships',
            queryset=_hospital_membership_queryset().order_by('doctor__full_name'),
        )
    )


class HospitalPublicView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, slug):
        hospital = (
            _hospital_organization_queryset()
            .filter(
                slug=slug,
                md_doctor__is_active=True,
            )
            .first()
        )
        if hospital is None:
            return Response(
                {'detail': 'Hospital not found'},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(HospitalPublicSerializer(hospital).data)


class HospitalOrganizationView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request):
        doctor = _verified_doctor(request)
        led_hospitals = _hospital_organization_queryset().filter(md_doctor=doctor)
        memberships = _hospital_membership_queryset().filter(doctor=doctor)
        invitation_ids = [
            membership.id
            for membership in memberships
            if membership.status == HospitalAssociateMembership.Status.INVITED
        ]
        return Response(
            {
                'led_hospitals': HospitalOrganizationSerializer(
                    led_hospitals,
                    many=True,
                ).data,
                'memberships': HospitalMembershipSerializer(
                    memberships,
                    many=True,
                ).data,
                'invitations': HospitalMembershipSerializer(
                    memberships.filter(id__in=invitation_ids),
                    many=True,
                ).data,
            }
        )

    @transaction.atomic
    def post(self, request):
        doctor = _verified_doctor(request)
        serializer = HospitalCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = dict(serializer.validated_data)
        stamp = validated.pop('stamp_file', None)
        hospital = HospitalOrganization(md_doctor=doctor, **validated)
        if stamp is not None:
            hospital.stamp_file.save(
                stamp.stored_name,
                ContentFile(stamp.content),
                save=False,
            )
        hospital.save()
        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'HOSPITAL_CREATED',
            'HospitalOrganization',
            {
                'hospital_id': str(hospital.id),
                'md_doctor_id': str(doctor.id),
                'name': hospital.name,
            },
        )
        hospital = _hospital_organization_queryset().get(pk=hospital.pk)
        return Response(
            HospitalOrganizationSerializer(hospital).data,
            status=status.HTTP_201_CREATED,
        )


class HospitalInviteView(APIView):
    permission_classes = [IsDoctorActor]

    @transaction.atomic
    def post(self, request, hospital_id):
        md, hospital = _hospital_for_md(request, hospital_id)
        serializer = HospitalInviteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        candidates = DoctorProfile.objects.filter(
            is_active=True,
            verification_status=REQUIRED_VERIFICATION_STATUS,
        )
        if data['council_reg_no']:
            target = candidates.filter(
                council_reg_no__iexact=data['council_reg_no']
            ).first()
        else:
            target = candidates.filter(email__iexact=data['email']).first()
        if target is None:
            return Response(
                {'detail': 'Approved doctor not found'},
                status=status.HTTP_404_NOT_FOUND,
            )
        if target.id == md.id:
            return Response(
                {'detail': 'The Hospital MD is already the hospital lead.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        membership = HospitalAssociateMembership.objects.filter(
            hospital=hospital,
            doctor=target,
        ).first()
        if (
            membership is not None
            and membership.status == HospitalAssociateMembership.Status.ACTIVE
        ):
            return Response(
                {'detail': 'Doctor is already an active associate.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if membership is None:
            membership = HospitalAssociateMembership.objects.create(
                hospital=hospital,
                doctor=target,
                department=data['department'],
                status=HospitalAssociateMembership.Status.INVITED,
            )
            created = True
        else:
            membership.department = data['department']
            membership.status = HospitalAssociateMembership.Status.INVITED
            membership.accepted_at = None
            membership.save(
                update_fields=['department', 'status', 'accepted_at']
            )
            created = False

        record_audit_log(
            request.demo_actor.get('email') or md.email,
            'DOCTOR',
            'HOSPITAL_ASSOCIATE_INVITED',
            'HospitalAssociateMembership',
            {
                'hospital_id': str(hospital.id),
                'doctor_id': str(target.id),
                'department': membership.department,
            },
        )
        membership = _hospital_membership_queryset().get(pk=membership.pk)
        return Response(
            HospitalMembershipSerializer(membership).data,
            status=(
                status.HTTP_201_CREATED
                if created
                else status.HTTP_200_OK
            ),
        )


class HospitalAcceptView(APIView):
    permission_classes = [IsDoctorActor]

    @transaction.atomic
    def post(self, request, hospital_id):
        doctor = _verified_doctor(request)
        hospital = get_object_or_404(HospitalOrganization, pk=hospital_id)
        membership = HospitalAssociateMembership.objects.filter(
            hospital=hospital,
            doctor=doctor,
        ).first()
        if membership is None:
            raise PermissionDenied(
                'No hospital association invitation exists for this doctor'
            )
        if membership.status == HospitalAssociateMembership.Status.ACTIVE:
            return Response(
                {'detail': 'Hospital association is already active.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if membership.status != HospitalAssociateMembership.Status.INVITED:
            raise PermissionDenied(
                'No pending hospital association invitation exists for this doctor'
            )
        membership.status = HospitalAssociateMembership.Status.ACTIVE
        membership.accepted_at = timezone.now()
        membership.save(update_fields=['status', 'accepted_at'])
        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'HOSPITAL_ASSOCIATE_ACCEPTED',
            'HospitalAssociateMembership',
            {
                'hospital_id': str(hospital.id),
                'doctor_id': str(doctor.id),
                'department': membership.department,
            },
        )
        membership = _hospital_membership_queryset().get(pk=membership.pk)
        return Response(HospitalMembershipSerializer(membership).data)


def _revenue_bucket(slots):
    paid_statuses = [
        ConsultationSlot.PaymentStatus.PAID,
        ConsultationSlot.PaymentStatus.SETTLED,
        ConsultationSlot.PaymentStatus.SIMULATED_PAID,
        ConsultationSlot.PaymentStatus.CONSULT_COMPLETED,
    ]
    pending_statuses = [
        ConsultationSlot.PaymentStatus.PENDING,
        ConsultationSlot.PaymentStatus.UPI_VERIFICATION_PENDING,
        ConsultationSlot.PaymentStatus.CREATED,
    ]
    paid_slots = slots.filter(payment_status__in=paid_statuses)
    cash_collected = (
        paid_slots.filter(payment_mode=ConsultationSlot.PaymentMode.CASH)
        .aggregate(total=Sum('fee_amount'))
        .get('total')
        or 0
    )
    upi_collected = (
        paid_slots.filter(payment_mode=ConsultationSlot.PaymentMode.UPI)
        .aggregate(total=Sum('fee_amount'))
        .get('total')
        or 0
    )
    pending = (
        slots.filter(payment_status__in=pending_statuses)
        .aggregate(total=Sum('fee_amount'))
        .get('total')
        or 0
    )
    return {
        'consultations': slots.count(),
        'cash_collected': int(cash_collected),
        'upi_collected': int(upi_collected),
        'pending': int(pending),
        'total_collected': int(cash_collected) + int(upi_collected),
    }


class HospitalMDOversightView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request, hospital_id):
        md, hospital = _hospital_for_md(request, hospital_id)
        doctor_filter = request.query_params.get('doctor_id')
        selected_doctor_id = None
        if doctor_filter:
            try:
                selected_doctor_id = UUID(str(doctor_filter))
            except (ValueError, TypeError, AttributeError):
                return Response(
                    {'detail': 'Invalid doctor_id.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        memberships = list(
            _hospital_membership_queryset()
            .filter(
                hospital=hospital,
                status__in=[
                    HospitalAssociateMembership.Status.ACTIVE,
                    HospitalAssociateMembership.Status.INVITED,
                ],
            )
            .order_by('doctor__full_name')
        )
        membership_by_doctor = {
            membership.doctor_id: membership for membership in memberships
        }
        if selected_doctor_id:
            if (
                selected_doctor_id not in membership_by_doctor
                and selected_doctor_id != md.id
            ):
                return Response(
                    {'detail': 'Doctor is not associated with this hospital.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        slots = ConsultationSlot.objects.filter(
            hospital=hospital,
        ).select_related('patient', 'doctor')
        if selected_doctor_id:
            slots = slots.filter(doctor_id=selected_doctor_id)
        slots = slots.order_by('-slot_time', '-created_at')
        slot_list = list(slots)

        prescriptions = DigitalPrescription.objects.filter(
            consultation__hospital=hospital,
        ).select_related('patient', 'doctor', 'consultation')
        if selected_doctor_id:
            prescriptions = prescriptions.filter(doctor_id=selected_doctor_id)
        prescriptions = prescriptions.order_by('consultation_id', '-issued_at')
        prescription_list = list(prescriptions)
        rx_by_consultation = {}
        for rx in prescription_list:
            rx_by_consultation.setdefault(rx.consultation_id, rx)

        consultation_rows = []
        for slot in slot_list:
            rx = rx_by_consultation.get(slot.id)
            membership = membership_by_doctor.get(slot.doctor_id)
            consultation_rows.append(
                {
                    'id': str(slot.id),
                    'patient_id': str(slot.patient_id),
                    'patient_name': slot.patient.full_name,
                    'patient_age': slot.patient.age,
                    'doctor_id': str(slot.doctor_id),
                    'doctor_name': slot.doctor.full_name,
                    'department': membership.department if membership else '',
                    'slot_time': slot.slot_time.isoformat(),
                    'queue_status': slot.queue_status,
                    'queue_status_label': slot.get_queue_status_display(),
                    'payment_status': slot.payment_status,
                    'payment_status_label': slot.get_payment_status_display(),
                    'payment_mode': slot.payment_mode,
                    'payment_mode_label': slot.get_payment_mode_display(),
                    'fee_amount': slot.fee_amount,
                    'amount_inr': str(slot.amount_inr),
                    'rx_id': str(rx.id) if rx else None,
                    'rx_code': rx.rx_code if rx else None,
                    'rx_status': rx.status if rx else 'NONE',
                    'rx_status_label': (
                        rx.get_status_display() if rx else 'No Rx issued'
                    ),
                    'symptoms': rx.symptoms if rx else [],
                    'clinical_notes': rx.clinical_notes if rx else '',
                    'medicines': rx.medicines if rx else [],
                }
            )

        today = timezone.localdate()
        revenue = []
        for membership in memberships:
            if (
                selected_doctor_id
                and membership.doctor_id != selected_doctor_id
            ):
                continue
            doctor_slots = ConsultationSlot.objects.filter(
                hospital=hospital,
                doctor_id=membership.doctor_id,
            )
            revenue.append(
                {
                    'doctor_id': str(membership.doctor_id),
                    'doctor_name': membership.doctor.full_name,
                    'department': membership.department,
                    'status': membership.status,
                    'daily': _revenue_bucket(
                        doctor_slots.filter(slot_time__date=today)
                    ),
                    'total': _revenue_bucket(doctor_slots),
                }
            )

        return Response(
            {
                'hospital': {
                    'id': str(hospital.id),
                    'name': hospital.name,
                    'slug': hospital.slug,
                    'city': hospital.city,
                    'address': hospital.address,
                    'hospital_upi_id': hospital.hospital_upi_id,
                },
                'md_doctor': DoctorProfileSerializer(md).data,
                'associates': HospitalMembershipSerializer(
                    memberships,
                    many=True,
                ).data,
                'selected_doctor_id': (
                    str(selected_doctor_id) if selected_doctor_id else None
                ),
                'date': today.isoformat(),
                'consultations': consultation_rows,
                'prescriptions': [
                    {
                        'id': str(rx.id),
                        'rx_code': rx.rx_code,
                        'consultation_id': str(rx.consultation_id),
                        'patient_id': str(rx.patient_id),
                        'patient_name': rx.patient.full_name,
                        'doctor_id': str(rx.doctor_id),
                        'doctor_name': rx.doctor.full_name,
                        'status': rx.status,
                        'status_label': rx.get_status_display(),
                        'symptoms': rx.symptoms,
                        'medicines': rx.medicines,
                        'clinical_notes': rx.clinical_notes,
                        'issued_at': rx.issued_at.isoformat(),
                    }
                    for rx in prescription_list
                ],
                'revenue': revenue,
            }
        )


def _current_doctor(request):
    doctor = get_doctor(request.demo_actor.get('profile_id'))
    if doctor is None or not doctor.is_active:
        raise PermissionDenied('Active doctor profile is required')
    return doctor


def _as_bool(value):
    if isinstance(value, bool):
        return value
    return str(value or '').strip().lower() in {'1', 'true', 'yes', 'on'}


class DoctorSubscriptionView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request):
        doctor = _current_doctor(request)
        return Response(DoctorSubscriptionSerializer(doctor).data)


class DoctorSubscriptionCreateOrderView(APIView):
    permission_classes = [IsDoctorActor]

    def post(self, request):
        doctor = _current_doctor(request)
        serializer = DoctorSubscriptionPlanSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order, error = create_razorpay_order(
            tier=serializer.validated_data['tier'],
            cycle=serializer.validated_data['cycle'],
            doctor_id=doctor.id,
            email=doctor.email,
        )
        if error:
            return Response(
                {'detail': error, 'razorpay_configured': False},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(order)


class DoctorSubscriptionActivateView(APIView):
    permission_classes = [IsDoctorActor]

    def post(self, request):
        doctor = _current_doctor(request)
        serializer = DoctorSubscriptionActivateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        details = plan_details(data['tier'], data['cycle'])
        if details is None:
            return Response(
                {'detail': 'Unsupported subscription plan.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        order_id = (data.get('razorpay_order_id') or '').strip()
        payment_id = (data.get('razorpay_payment_id') or '').strip()
        signature = (data.get('razorpay_signature') or '').strip()
        if order_id or payment_id or signature:
            if not (
                order_id
                and payment_id
                and verify_razorpay_signature(
                    order_id=order_id,
                    payment_id=payment_id,
                    signature=signature,
                )
            ):
                return Response(
                    {'detail': 'Invalid Razorpay payment signature.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        with transaction.atomic():
            now = timezone.now()
            base = now
            if doctor.subscription_expires_at and doctor.subscription_expires_at > now:
                base = doctor.subscription_expires_at
            doctor.subscription_tier = data['tier']
            doctor.billing_cycle = data['cycle']
            doctor.subscription_expires_at = base + timedelta(days=details['days'])
            doctor.subscription_status = DoctorProfile.SubscriptionStatus.ACTIVE
            doctor.save(
                update_fields=[
                    'subscription_tier',
                    'billing_cycle',
                    'subscription_expires_at',
                    'subscription_status',
                ]
            )
            record_audit_log(
                actor_id=doctor.id,
                actor_role='DOCTOR',
                action_type='DOCTOR_SUBSCRIPTION_ACTIVATED',
                resource_type='DOCTOR_PROFILE',
                metadata={
                    'tier': data['tier'],
                    'cycle': data['cycle'],
                    'amount_inr': details['amount_inr'],
                    'days': details['days'],
                    'payment_ref_tail': data['payment_ref'][-4:],
                },
            )

        payload = DoctorSubscriptionSerializer(doctor).data
        payload['plan'] = details
        payload['payment_ref'] = data['payment_ref']
        return Response(payload)


def _certificate_audit_payload(doctor):
    event_types = [
        'DOCTOR_CERTIFICATE_UPLOADED',
        'DOCTOR_CERTIFICATE_PURGED',
        'DOCTOR_CERTIFICATE_VIEWED',
        'DOCTOR_CREDENTIAL_REVIEWED',
        'DOCTOR_QUALIFICATION_UPGRADE_REQUESTED',
        'DOCTOR_QUALIFICATION_UPGRADE_APPROVED',
        'DOCTOR_QUALIFICATION_UPGRADE_REJECTED',
        'DOCTOR_QUALIFICATION_DOC_VIEWED',
    ]
    audit_trail = []
    for event in AuditLog.objects.filter(
        target_resource_type='DoctorProfile',
        action_type__in=event_types,
    ).order_by('-timestamp'):
        metadata = event.metadata_json if isinstance(event.metadata_json, dict) else {}
        if str(metadata.get('doctor_id')) != str(doctor.id):
            continue
        audit_trail.append(
            {
                'id': str(event.id),
                'timestamp': event.timestamp.isoformat(),
                'actor_hashed_id': event.actor_hashed_id,
                'actor_role': event.actor_role,
                'action_type': event.action_type,
                'metadata': metadata,
            }
        )
    return {
        'doctor_id': str(doctor.id),
        'verification_status': doctor.verification_status,
        'certificate_available': bool(doctor.certificate_file),
        'certificate_sha256': doctor.certificate_sha256,
        'certificate_uploaded_at': (
            doctor.certificate_uploaded_at.isoformat()
            if doctor.certificate_uploaded_at
            else None
        ),
        'certificate_purged_at': (
            doctor.certificate_purged_at.isoformat()
            if doctor.certificate_purged_at
            else None
        ),
        'anti_quackery_declared': doctor.anti_quackery_declared,
        'audit_trail': audit_trail,
        'audit_logs': audit_trail,
    }


class DoctorCertificateUploadView(APIView):
    permission_classes = [IsDoctorActor]

    @transaction.atomic
    def post(self, request):
        doctor = _current_doctor(request)
        declared = _as_bool(
            request.data.get('anti_quackery_declared')
            or request.data.get('anti_quackery_declaration')
        )
        if not declared:
            return Response(
                {
                    'detail': (
                        'Anti-Quackery Legal Declaration is required before '
                        'certificate upload.'
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_file = (
            request.FILES.get('certificate_file')
            or request.FILES.get('certificate')
            or request.FILES.get('file')
        )
        if uploaded_file is None:
            return Response(
                {'detail': 'A certificate file is required'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            processed = process_certificate_upload(uploaded_file)
        except UploadValidationError as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if doctor.certificate_file:
            doctor.certificate_file.delete(save=False)
        doctor.certificate_file.save(
            processed.stored_name,
            ContentFile(processed.content),
            save=False,
        )
        doctor.certificate_sha256 = processed.sha256
        doctor.certificate_uploaded_at = timezone.now()
        doctor.certificate_purged_at = None
        doctor.anti_quackery_declared = True
        doctor.save(
            update_fields=[
                'certificate_file',
                'certificate_sha256',
                'certificate_uploaded_at',
                'certificate_purged_at',
                'anti_quackery_declared',
            ]
        )

        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'DOCTOR_CERTIFICATE_UPLOADED',
            'DoctorProfile',
            {
                'doctor_id': str(doctor.id),
                'certificate_sha256': processed.sha256,
                'mime_type': processed.mime_type,
                'file_size_bytes': processed.size,
                'anti_quackery_declared': True,
                'watermark': certificate_watermark_text(),
            },
        )
        payload = _certificate_audit_payload(doctor)
        payload.update(
            {
                'detail': 'Certificate uploaded and digitally fingerprinted.',
                'watermark': certificate_watermark_text(),
            }
        )
        return Response(payload, status=status.HTTP_201_CREATED)


class DoctorCertificatePurgeView(APIView):
    permission_classes = [IsDoctorActor]

    @transaction.atomic
    def delete(self, request):
        doctor = _current_doctor(request)
        if doctor.verification_status != REQUIRED_VERIFICATION_STATUS:
            return Response(
                {
                    'detail': (
                        'Only an approved doctor can purge the raw certificate copy'
                    )
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        if not doctor.certificate_file:
            return Response(
                {'detail': 'No raw certificate copy is stored'},
                status=status.HTTP_404_NOT_FOUND,
            )

        doctor.certificate_file.delete(save=False)
        doctor.certificate_file = ''
        doctor.certificate_purged_at = timezone.now()
        doctor.save(
            update_fields=['certificate_file', 'certificate_purged_at']
        )
        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'DOCTOR_CERTIFICATE_PURGED',
            'DoctorProfile',
            {
                'doctor_id': str(doctor.id),
                'certificate_sha256': doctor.certificate_sha256,
                'verification_status': doctor.verification_status,
            },
        )
        return Response(
            {
                **_certificate_audit_payload(doctor),
                'detail': (
                    'Raw certificate copy purged. Your verified status and '
                    'fingerprint are retained.'
                ),
            }
        )


class DoctorCredentialAuditView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request):
        doctor = _current_doctor(request)
        return Response(_certificate_audit_payload(doctor))


class DoctorSelfProfileView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request):
        doctor = _current_doctor(request)
        return Response(DoctorSelfProfileSerializer(doctor).data)

    @transaction.atomic
    def patch(self, request):
        return self._update(request, partial=True)

    @transaction.atomic
    def put(self, request):
        return self._update(request, partial=False)

    def _update(self, request, *, partial):
        doctor = _current_doctor(request)
        serializer = DoctorProfileUpdateSerializer(
            doctor,
            data=request.data,
            partial=partial,
        )
        serializer.is_valid(raise_exception=True)
        doctor = serializer.save()
        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'DOCTOR_PROFILE_UPDATED',
            'DoctorProfile',
            {
                'doctor_id': str(doctor.id),
                'fields': sorted(str(key) for key in serializer.validated_data),
                'live_opd_status': doctor.live_opd_status,
            },
        )
        doctor.refresh_from_db()
        return Response(DoctorSelfProfileSerializer(doctor).data)


class DoctorAvatarView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request):
        doctor = _current_doctor(request)
        if not doctor.avatar:
            return Response(
                {'detail': 'Profile photo not uploaded'},
                status=status.HTTP_404_NOT_FOUND,
            )
        content_type = (
            mimetypes.guess_type(doctor.avatar.name)[0]
            or 'application/octet-stream'
        )
        return FileResponse(
            doctor.avatar.open('rb'),
            content_type=content_type,
        )


class DoctorQualificationUpgradeView(APIView):
    permission_classes = [IsDoctorActor]

    @transaction.atomic
    def post(self, request):
        doctor = _current_doctor(request)
        serializer = QualificationUpgradeSerializer(
            data=request.data,
            context={'doctor': doctor},
        )
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        processed = data['certificate_file']
        if doctor.pending_qualification_doc:
            try:
                doctor.pending_qualification_doc.delete(save=False)
            except OSError:
                pass
        doctor.pending_qualification = data['new_qualification']
        doctor.pending_council_reg_number = data['new_council_reg']
        doctor.pending_qualification_doc.save(
            processed.stored_name,
            ContentFile(processed.content),
            save=False,
        )
        doctor.save(
            update_fields=[
                'pending_qualification',
                'pending_council_reg_number',
                'pending_qualification_doc',
            ]
        )
        record_audit_log(
            request.demo_actor.get('email') or doctor.email,
            'DOCTOR',
            'DOCTOR_QUALIFICATION_UPGRADE_REQUESTED',
            'DoctorProfile',
            {
                'doctor_id': str(doctor.id),
                'pending_qualification': doctor.pending_qualification,
                'pending_council_reg_number': doctor.pending_council_reg_number,
                'certificate_sha256': processed.sha256,
                'mime_type': processed.mime_type,
                'file_size_bytes': processed.size,
            },
        )
        payload = DoctorSelfProfileSerializer(doctor).data
        payload['detail'] = (
            'Qualification upgrade request submitted for Super Admin review.'
        )
        return Response(payload, status=status.HTTP_200_OK)


class DoctorQualificationDocView(APIView):
    permission_classes = [IsDoctorActor]

    def get(self, request):
        doctor = _current_doctor(request)
        if not doctor.pending_qualification_doc:
            return Response(
                {'detail': 'Qualification upgrade document is not available'},
                status=status.HTTP_404_NOT_FOUND,
            )
        content_type = (
            mimetypes.guess_type(doctor.pending_qualification_doc.name)[0]
            or 'application/octet-stream'
        )
        with doctor.pending_qualification_doc.open('rb') as handle:
            content = handle.read()
        return HttpResponse(content, content_type=content_type)


class DoctorAdminQualificationDocView(APIView):
    permission_classes = [IsSuperAdminActor]

    def get(self, request, doctor_id):
        doctor = get_object_or_404(DoctorProfile, pk=doctor_id)
        if not doctor.pending_qualification_doc:
            return Response(
                {'detail': 'Qualification upgrade document is not available'},
                status=status.HTTP_404_NOT_FOUND,
            )
        record_audit_log(
            request.demo_actor.get('email') or 'super-admin',
            'SUPER_ADMIN',
            'DOCTOR_QUALIFICATION_DOC_VIEWED',
            'DoctorProfile',
            {'doctor_id': str(doctor.id)},
        )
        content_type = (
            mimetypes.guess_type(doctor.pending_qualification_doc.name)[0]
            or 'application/octet-stream'
        )
        with doctor.pending_qualification_doc.open('rb') as handle:
            content = handle.read()
        return HttpResponse(content, content_type=content_type)


class DoctorCertificateFileView(APIView):
    permission_classes = [IsSuperAdminActor]

    def get(self, request, doctor_id):
        doctor = get_object_or_404(DoctorProfile, pk=doctor_id)
        if not doctor.certificate_file:
            return Response(
                {'detail': 'Certificate copy is not available'},
                status=status.HTTP_404_NOT_FOUND,
            )
        record_audit_log(
            request.demo_actor.get('email') or 'super-admin',
            'SUPER_ADMIN',
            'DOCTOR_CERTIFICATE_VIEWED',
            'DoctorProfile',
            {
                'doctor_id': str(doctor.id),
                'certificate_sha256': doctor.certificate_sha256,
            },
        )
        content_type = (
            mimetypes.guess_type(doctor.certificate_file.name)[0]
            or 'application/octet-stream'
        )
        return FileResponse(
            doctor.certificate_file.open('rb'),
            content_type=content_type,
        )
