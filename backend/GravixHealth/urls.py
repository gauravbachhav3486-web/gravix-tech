"""GravixHealth URL Configuration"""

from django.contrib import admin
from django.urls import path, include
from django.http import JsonResponse

from accounts.views import NotificationListView, NotificationReadAllView

def health_check(request):
    """Health check endpoint for deployment monitoring."""
    return JsonResponse({
        "status": "ok",
        "service": "gravix-health",
        "database": "sqlite-local"
    })

urlpatterns = [
    path('', health_check, name='root_health_check'),
    path('admin/', admin.site.urls),
    path('api/health/', health_check, name='health_check'),
    path('api/auth/', include('accounts.urls')),
    path('api/notifications/', NotificationListView.as_view(), name='notifications-list'),
    path(
        'api/notifications/read-all/',
        NotificationReadAllView.as_view(),
        name='notifications-read-all',
    ),
    path('api/patients/', include('patients.urls')),
    path('api/doctors/', include('doctors.urls')),
    path('api/reports/', include('reports_ai.urls')),
    path('api/consultations/', include('consultations.urls')),
    path('api/', include('super_admin.urls')),
]