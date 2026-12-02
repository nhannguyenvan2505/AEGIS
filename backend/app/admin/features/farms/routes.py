import uuid
from datetime import datetime, timezone

from flask import Blueprint, request

from app.admin.core import sensors
from app.admin.core.security import ApiError, audit, body, ok, pick, require_role

from . import repository as repo
from . import writes
from .validation import farm_fields, plot_fields

bp = Blueprint('admin_farms', __name__, url_prefix='/api/admin')
PLOT_FILTERS = ('farm_id', 'owner_id', 'status', 'crop_type')


def _found(row, message):
    if row is None:
        raise ApiError('not_found', message, 404)
    return row


@bp.get('/farms')
@require_role()
def list_farms():
    items, page, size, total = repo.list_farms(request.args.get('owner_id'), request.args.get('q'), request.args.get('user'))
    return ok(items=items, page=page, page_size=size, total=total)


@bp.get('/farms/<identifier>')
@require_role()
def get_farm(identifier):
    return ok(farm=_found(repo.farm(identifier), 'Không tìm thấy nông trại.'), plots=repo.plots_of_farm(identifier))


@bp.get('/plots')
@require_role()
def list_plots():
    filters = {k: request.args[k] for k in PLOT_FILTERS if request.args.get(k)}
    items, page, size, total = repo.list_plots(filters, request.args.get('q'), request.args.get('user'),
                                               request.args.get('group') == 'owner')
    return ok(items=items, page=page, page_size=size, total=total)


@bp.get('/plots/<identifier>')
@require_role()
def get_plot(identifier):
    plot = _found(repo.plot(identifier), 'Không tìm thấy ruộng.')
    devices = repo.plot_devices(identifier)
    return ok(plot=plot, seasons=repo.seasons_of_plot(identifier), devices=devices,
              sensors=sensors.slots(d['sensor_type'] for d in devices))


@bp.get('/seasons/<identifier>')
@require_role()
def get_season(identifier):
    season = _found(repo.season(identifier), 'Không tìm thấy mùa vụ.')
    return ok(season=season, devices=repo.season_devices(identifier), revisions=repo.season_revisions(identifier),
              cultivation_profile=repo.season_profile(identifier))


def _now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def _non_empty(fields):
    if not fields:
        raise ApiError('invalid_body', 'Không có trường nào để cập nhật.', 400)
    return fields


@bp.post('/farms')
@require_role('admin')
def create_farm():
    data = body()
    owner = writes.owner_user(data.get('owner_id'))
    if owner is None:
        raise ApiError('not_found', 'Không tìm thấy chủ sở hữu (owner_id).', 404)
    fields = farm_fields(data, creating=True)
    identifier = str(uuid.uuid4())
    writes.insert_farm(dict(fields, id=identifier, user_id=owner['user_id'], now=_now()))
    audit('farm.create', 'farm', identifier, {'owner_id': data['owner_id'], **fields})
    return ok(id=identifier), 201


@bp.put('/farms/<identifier>')
@require_role('admin')
def update_farm(identifier):
    farm = _found(writes.farm_row(identifier), 'Không tìm thấy nông trại.')
    data = pick(body(), ('name', 'address', 'manager', 'notes'))  # owner_id bị bỏ qua có chủ đích
    fields = _non_empty(farm_fields(data, creating=False))
    writes.update_farm(farm['farm_id'], fields, _now())
    audit('farm.update', 'farm', identifier, {'after': fields})
    return ok()


@bp.post('/farms/<identifier>/plots')
@require_role('admin')
def create_plot(identifier):
    farm = _found(writes.farm_row(identifier), 'Không tìm thấy nông trại.')
    fields = plot_fields(body(), creating=True)  # ruộng luôn thuộc chủ sở hữu của nông trại
    plot_id = str(uuid.uuid4())
    writes.insert_plot(dict(fields, id=plot_id, farm_id=farm['farm_id'], user_id=farm['owner_user_id'], now=_now()))
    audit('plot.create', 'plot', plot_id, {'farm_id': identifier, **fields})
    return ok(id=plot_id), 201


@bp.put('/plots/<identifier>')
@require_role('admin')
def update_plot(identifier):
    plot = _found(writes.plot_row(identifier), 'Không tìm thấy ruộng.')
    data = pick(body(), ('name', 'area_ha', 'crop_type', 'soil_type', 'location_text', 'status'))
    fields = _non_empty(plot_fields(data, creating=False))
    writes.update_plot(plot['field_id'], fields)
    audit('plot.update', 'plot', identifier, {'after': fields})
    return ok()
