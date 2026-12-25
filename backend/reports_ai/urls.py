from django.urls import path

from .views import (
    AdvisedLabTestView,
    ReportDoctorReviewView,
    ReportFileView,
    ReportListView,
    ReportRegenerateAIView,
    ReportUploadView,
    ReportVerifyView,
)

urlpatterns = [
    path('', ReportListView.as_view(), name='report-list'),
    path('upload/', ReportUploadView.as_view(), name='report-upload'),
    path('advised-tests/', AdvisedLabTestView.as_view(), name='advised-test-list-create'),
    path('<uuid:report_id>/file/', ReportFileView.as_view(), name='report-file'),
    path(
        '<uuid:report_id>/regenerate-ai/',
        ReportRegenerateAIView.as_view(),
        name='report-regenerate-ai',
    ),
    path(
        '<uuid:report_id>/doctor-review/',
        ReportDoctorReviewView.as_view(),
        name='report-doctor-review',
    ),
    path(
        '<uuid:report_id>/verify/',
        ReportVerifyView.as_view(),
        name='report-verify',
    ),
]
