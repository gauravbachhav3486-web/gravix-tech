from django.urls import path

from doctors.views import (
    DoctorAdminQualificationDocView,
    DoctorCertificateFileView,
)

from .views import (
    AuditLogListView,
    CredentialingListView,
    CredentialingReviewView,
    GrievanceListCreateView,
    GrievanceResolveView,
    RefundEscalationListView,
    RefundEscalationResolveView,
)

urlpatterns = [
    path('grievances/', GrievanceListCreateView.as_view(), name='grievance-list-create'),
    path(
        'admin/credentialing/',
        CredentialingListView.as_view(),
        name='admin-credentialing-list',
    ),
    path(
        'admin/credentialing/<uuid:doctor_id>/review/',
        CredentialingReviewView.as_view(),
        name='admin-credentialing-review',
    ),
    path(
        'admin/credentialing/<uuid:doctor_id>/certificate/',
        DoctorCertificateFileView.as_view(),
        name='admin-doctor-certificate',
    ),
    path(
        'admin/credentialing/<uuid:doctor_id>/qualification-doc/',
        DoctorAdminQualificationDocView.as_view(),
        name='admin-doctor-qualification-doc',
    ),
    path(
        'admin/grievances/<uuid:ticket_id>/resolve/',
        GrievanceResolveView.as_view(),
        name='admin-grievance-resolve',
    ),
    path('admin/audit-logs/', AuditLogListView.as_view(), name='admin-audit-logs'),
    path(
        'super-admin/refund-escalations/',
        RefundEscalationListView.as_view(),
        name='super-admin-refund-escalations',
    ),
    path(
        'super-admin/refund-escalations/<uuid:consultation_id>/resolve/',
        RefundEscalationResolveView.as_view(),
        name='super-admin-refund-escalation-resolve',
    ),
    path(
        'admin/refund-escalations/',
        RefundEscalationListView.as_view(),
        name='admin-refund-escalations',
    ),
    path(
        'admin/refund-escalations/<uuid:consultation_id>/resolve/',
        RefundEscalationResolveView.as_view(),
        name='admin-refund-escalation-resolve',
    ),
]
