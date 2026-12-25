from django.urls import path

from .views import (
    PatientConsentGrantView,
    PatientConsentListView,
    PatientConsentRevokeView,
    PatientEmergencyUpdateView,
    PatientFamilyAddView,
    PatientFamilyDeleteView,
    PatientFamilyListView,
    PatientMeView,
)

urlpatterns = [
    path('me/', PatientMeView.as_view(), name='patient-me'),
    path(
        'family/',
        PatientFamilyListView.as_view(),
        name='patient-family-list',
    ),
    path(
        'family/add/',
        PatientFamilyAddView.as_view(),
        name='patient-family-add',
    ),
    path(
        'family/<uuid:member_id>/delete/',
        PatientFamilyDeleteView.as_view(),
        name='patient-family-delete',
    ),
    path(
        'me/emergency/',
        PatientEmergencyUpdateView.as_view(),
        name='patient-emergency-update',
    ),
    path(
        'consents/',
        PatientConsentListView.as_view(),
        name='patient-consent-list',
    ),
    path(
        'consents/grant/',
        PatientConsentGrantView.as_view(),
        name='patient-consent-grant',
    ),
    path(
        'consents/<uuid:doctor_id>/revoke/',
        PatientConsentRevokeView.as_view(),
        name='patient-consent-revoke',
    ),
]
