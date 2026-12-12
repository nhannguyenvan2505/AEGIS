# AEGIS backend images. Build context: the repository root (see Dockerfile.dockerignore).
#   --target backend  web server, MQTT listener, push worker and database preparation
#   --target forecast synthetic forecast model, reachable from the web server only
#   --target tools    migrations and backups: the same code next to the MySQL and MongoDB tools
# No image contains secrets or uploads. Image-detection weights are not included; the
# small synthetic forecast models are part of the forecast image.
# Railway selects the backend image. Standalone builds default to tools.
ARG AEGIS_IMAGE_STAGE=tools
FROM python:3.11-slim-bookworm AS backend

WORKDIR /app/backend
COPY backend/requirements.txt backend/requirements-serve.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r requirements-serve.txt

COPY backend/app ./app
COPY backend/database ./database
# register_models.py reads the model manifests; audit_iot_data.py checks stored IoT data.
COPY ai_service/api/checkpoint.json ai_service/api/gatekeeper.json ai_service/api/ensemble.json /app/ai_service/api/
COPY tools/audit_iot_data.py /app/tools/
# Pilot APIs (forecast, follow-up). The model itself runs in the forecast image; the web
# server only needs the feature preparation code and the synthetic demo inputs.
COPY backend/pilot_app.py backend/serve_pilot.py ./
COPY frontend/*.py frontend/forecast_alert_policy.json /app/frontend/
COPY forecast_demo/runtime /app/forecast_demo/runtime
COPY forecast_demo/bundle/dataset_manifest.json forecast_demo/bundle/input_ready.synthetic.json /app/forecast_demo/bundle/
COPY tools/forecast_demo.py /app/tools/

# Named volumes take their first ownership from these directories.
RUN useradd --system --uid 10001 --no-create-home aegis \
    && mkdir -p mysql-instance/uploads /app/run /app/pilot_data \
    && chown -R 10001 mysql-instance /app/run /app/pilot_data

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
USER 10001
EXPOSE 5000
# One worker when the image runs on its own: with MQTT enabled in this process, each extra
# worker would subscribe again. deploy/compose.yaml runs several (MQTT has its own service there).
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "1", "--threads", "16", "--timeout", "90", "app:create_app()"]


# Loads the pinned synthetic models. Answers on 127.0.0.1 unless --host says otherwise.
FROM python:3.11-slim-bookworm AS forecast
WORKDIR /app/forecast_demo
COPY forecast_demo/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY forecast_demo/runtime ./runtime
COPY forecast_demo/bundle ./bundle
COPY forecast_demo/weather_bundle ./weather_bundle
RUN useradd --system --uid 10001 --no-create-home aegis
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
USER 10001
CMD ["python", "runtime/serve_synthetic_forecast.py", "--port", "8001"]


FROM mysql:8.4 AS tools
USER root
# mongodump and mongorestore come from MongoDB's own repository (same series as the server).
RUN rpm --import https://pgp.mongodb.com/server-7.0.asc \
    && printf '%s\n' '[mongodb-org-7.0]' 'name=MongoDB' \
       'baseurl=https://repo.mongodb.org/yum/redhat/9/mongodb-org/7.0/$basearch/' \
       'enabled=1' 'gpgcheck=1' 'gpgkey=https://pgp.mongodb.com/server-7.0.asc' \
       > /etc/yum.repos.d/mongodb-org-7.0.repo \
    && microdnf install -y python3.11 python3.11-pip mongodb-database-tools \
    && microdnf clean all
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN python3.11 -m pip install --no-cache-dir -r requirements.txt
COPY --from=backend /app /app
# COPY resets ownership. A fresh uploads volume mounted here first must stay writable
# for the backend (same uid).
RUN chown -R 10001 /app/backend/mysql-instance
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
USER 10001
ENTRYPOINT []
CMD ["python3.11", "database/migrate.py", "--status"]

FROM ${AEGIS_IMAGE_STAGE} AS standalone
