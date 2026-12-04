#!/usr/bin/env python3
"""Create or update the whenwemeet Grafana data source, folder and product dashboard.

Usage: python3 tools/grafana_setup.py [env-file]   (default: deploy/.env.prod)

Reads GRAFANA_URL, GRAFANA_SA_TOKEN (service account; Admin role needed to manage
data sources) and STATS_TOKEN (same value as the Pages secret used by /api/stats).
Optional: CLOUDFLARE_ANALYTICS_TOKEN (Account Analytics: Read only) and
CLOUDFLARE_ACCOUNT_ID add a "Visitors" row from Cloudflare Web Analytics.
Safe to re-run: everything is upserted by fixed uid.
"""
import json, sys, urllib.request

if len(sys.argv) > 1 and sys.argv[1] in ('-h', '--help'):
    print(__doc__); sys.exit(0)
ENV_FILE = sys.argv[1] if len(sys.argv) > 1 else 'deploy/.env.prod'
env = dict(l.rstrip('\n').split('=', 1) for l in open(ENV_FILE) if '=' in l and not l.startswith('#'))
G = env['GRAFANA_URL'].rstrip('/'); T = env['GRAFANA_SA_TOKEN']

def call(method, path, body=None):
    r = urllib.request.Request(G + path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={'Authorization': 'Bearer ' + T, 'Content-Type': 'application/json'})
    try: return json.load(urllib.request.urlopen(r))
    except urllib.error.HTTPError as e: return {'_status': e.code, **json.loads(e.read() or b'{}')}

# --- data source and folder ---
ds = {
  'uid': 'whenwemeet-stats', 'name': 'whenwemeet-stats', 'type': 'yesoreyeram-infinity-datasource', 'access': 'proxy',
  'jsonData': {'auth_method': 'bearerToken', 'allowedHosts': ['https://whenwemeet.io'], 'timeoutInSeconds': 30},
  'secureJsonData': {'bearerToken': env['STATS_TOKEN']},
}
existing = call('GET', '/api/datasources/name/whenwemeet-stats')
if existing.get('uid'):
    ds['uid'] = existing['uid']
    res = call('PUT', f"/api/datasources/uid/{existing['uid']}", ds)
else:
    res = call('POST', '/api/datasources', ds)
d = res.get('datasource', res)
print('datasource:', 'whenwemeet-stats', 'FAILED: ' + str(res.get('message')) if res.get('_status') else 'ok')

def upsert_datasource(body):
    existing = call('GET', '/api/datasources/name/' + body['name'])
    if existing.get('uid'):
        body['uid'] = existing['uid']
        res = call('PUT', f"/api/datasources/uid/{existing['uid']}", body)
    else:
        res = call('POST', '/api/datasources', body)
    print('datasource:', body['name'], 'FAILED: ' + str(res.get('message')) if res.get('_status') else 'ok')

# Cloudflare Web Analytics (visitors). Needs a read-only token, never the deploy token.
CF_TOKEN = env.get('CLOUDFLARE_ANALYTICS_TOKEN', '').strip()
CF_ACCOUNT = env.get('CLOUDFLARE_ACCOUNT_ID', '').strip()
CF_SITE_TAG = env.get('CLOUDFLARE_WEB_ANALYTICS_SITE_TAG', 'a5939a46107641fbbd4eec1970c686a3').strip()
if CF_TOKEN and CF_ACCOUNT:
    upsert_datasource({
      'uid': 'whenwemeet-cloudflare', 'name': 'whenwemeet-cloudflare', 'type': 'yesoreyeram-infinity-datasource', 'access': 'proxy',
      'jsonData': {'auth_method': 'bearerToken', 'allowedHosts': ['https://api.cloudflare.com'], 'timeoutInSeconds': 30},
      'secureJsonData': {'bearerToken': CF_TOKEN},
    })
else:
    print('visitors row: skipped (set CLOUDFLARE_ANALYTICS_TOKEN and CLOUDFLARE_ACCOUNT_ID to add it)')
f = call('GET', '/api/folders/whenwemeet')
if f.get('_status') == 404:
    f = call('POST', '/api/folders', {'uid': 'whenwemeet', 'title': 'whenwemeet'})
print('folder:', f.get('uid') or 'whenwemeet', '(could not verify: ' + f['message'] + ')' if f.get('_status') else 'ok')

# --- dashboard ---

DS = {'type': 'yesoreyeram-infinity-datasource', 'uid': 'whenwemeet-stats'}
URL = 'https://whenwemeet.io/api/stats'
def target(root, cols, url=URL):
    return {'refId': 'A', 'datasource': DS, 'type': 'json', 'source': 'url', 'parser': 'backend', 'format': 'table',
            'url': url, 'url_options': {'method': 'GET', 'data': ''}, 'root_selector': root,
            'columns': [{'selector': s, 'text': t, 'type': ty} for s, t, ty in cols]}

panels, pid, y = [], [1], [0]
def nid():
    pid[0] += 1; return pid[0]
def row(title):
    panels.append({'type': 'row', 'title': title, 'id': nid(), 'collapsed': False, 'gridPos': {'h': 1, 'w': 24, 'x': 0, 'y': y[0]}, 'panels': []}); y[0] += 1
def stat(title, root, sel, x, w, h=4, unit='short', desc=''):
    panels.append({'type': 'stat', 'title': title, 'id': nid(), 'description': desc, 'datasource': DS,
        'gridPos': {'h': h, 'w': w, 'x': x, 'y': y[0]},
        'targets': [target(root, [(sel, title, 'number')])],
        'options': {'reduceOptions': {'calcs': ['lastNotNull'], 'fields': '', 'values': False}, 'colorMode': 'value', 'graphMode': 'none', 'textMode': 'value', 'justifyMode': 'center'},
        'fieldConfig': {'defaults': {'unit': unit, 'color': {'mode': 'fixed', 'fixedColor': 'blue'}, 'decimals': None}, 'overrides': []}})
def bars(title, field, label, x, w, color):
    panels.append({'type': 'barchart', 'title': title, 'id': nid(), 'datasource': DS,
        'gridPos': {'h': 8, 'w': w, 'x': x, 'y': y[0]},
        'targets': [target('monthly', [('month', 'Month', 'string'), (field, label, 'number')])],
        'options': {'xField': 'Month', 'orientation': 'vertical', 'showValue': 'always', 'legend': {'showLegend': False, 'displayMode': 'list', 'placement': 'bottom'}, 'barWidth': 0.7, 'xTickLabelRotation': -45},
        'fieldConfig': {'defaults': {'color': {'mode': 'fixed', 'fixedColor': color}, 'custom': {'fillOpacity': 80}}, 'overrides': []}})
def table(title, root, cols, x, w, h=8):
    panels.append({'type': 'table', 'title': title, 'id': nid(), 'datasource': DS,
        'gridPos': {'h': h, 'w': w, 'x': x, 'y': y[0]}, 'targets': [target(root, cols)],
        'options': {'showHeader': True, 'cellHeight': 'sm'}, 'fieldConfig': {'defaults': {}, 'overrides': []}})
def bargauge(title, root, cols, x, w, h=8, unit='short'):
    panels.append({'type': 'bargauge', 'title': title, 'id': nid(), 'datasource': DS,
        'gridPos': {'h': h, 'w': w, 'x': x, 'y': y[0]}, 'targets': [target(root, cols)],
        'options': {'reduceOptions': {'calcs': ['lastNotNull'], 'fields': '', 'values': True}, 'orientation': 'horizontal', 'displayMode': 'basic', 'showUnfilled': True, 'valueMode': 'color', 'namePlacement': 'left', 'sizing': 'auto'},
        'fieldConfig': {'defaults': {'unit': unit, 'min': 0, 'color': {'mode': 'fixed', 'fixedColor': 'green'}}, 'overrides': []}})

# --- usage over time (durable counters; follow the $bucket switch and the time picker) ---
USAGE_URL = URL + '?bucket=${bucket}&from=${__from}&to=${__to}'
USAGE_NOTE = ('Counted when it happens and kept after events are deleted by retention. '
              'Active = opened, joined or voted at least once in the period. Starts on 2026-12-04; '
              'events/participants before that are backfilled only for events still stored then.')
row('Usage over time (switch Day / Week / Month / Year above)')
for i, (t, sel, d) in enumerate([('Active events', 'active_events', 'Distinct events opened, joined or voted on'),
                                 ('Active voters', 'active_voters', 'Distinct participants who saved votes'),
                                 ('New events', 'events_created', 'Events created (including duplicates)'),
                                 ('New participants', 'participants_joined', 'People who joined an event'),
                                 ('Votes saved', 'votes_saved', 'Vote saves (one per change a voter makes)'),
                                 ('Events closed', 'events_closed', 'Events where the organizer locked a final time')]):
    panels.append({'type': 'stat', 'title': t + ' (this $bucket)', 'id': nid(), 'description': d + '. ' + USAGE_NOTE, 'datasource': DS,
        'gridPos': {'h': 4, 'w': 4, 'x': i * 4, 'y': y[0]},
        'targets': [target('usage.current.${bucket}', [(sel, t, 'number')], USAGE_URL)],
        'options': {'reduceOptions': {'calcs': ['lastNotNull'], 'fields': '', 'values': False}, 'colorMode': 'value', 'graphMode': 'none', 'textMode': 'value', 'justifyMode': 'center'},
        'fieldConfig': {'defaults': {'unit': 'short', 'color': {'mode': 'fixed', 'fixedColor': 'purple'}}, 'overrides': []}})
y[0] += 4
def usage_chart(title, fields, x, w, desc):
    cols = [('start', 'Period start', 'timestamp')] + [(f, label, 'number') for f, label in fields]
    panels.append({'type': 'timeseries', 'title': title, 'id': nid(), 'description': desc + ' ' + USAGE_NOTE, 'datasource': DS,
        'gridPos': {'h': 8, 'w': w, 'x': x, 'y': y[0]}, 'targets': [target('usage.series', cols, USAGE_URL)],
        'options': {'legend': {'showLegend': True, 'displayMode': 'list', 'placement': 'bottom'}, 'tooltip': {'mode': 'multi'}},
        'fieldConfig': {'defaults': {'custom': {'drawStyle': 'bars', 'fillOpacity': 70, 'barAlignment': -1, 'lineWidth': 1}, 'min': 0, 'decimals': 0}, 'overrides': []}})
usage_chart('Active events and voters per $bucket', [('active_events', 'Active events'), ('active_voters', 'Active voters')], 0, 12, 'Distinct events and voters active in each period.')
usage_chart('New events and participants per $bucket', [('events_created', 'New events'), ('participants_joined', 'New participants')], 12, 12, 'Created events and joins in each period.')
y[0] += 8
usage_chart('Votes saved per $bucket', [('votes_saved', 'Votes saved')], 0, 12, 'Vote saves in each period.')
usage_chart('Events closed and duplicated per $bucket', [('events_closed', 'Closed'), ('events_duplicated', 'Duplicated')], 12, 12, 'Organizer actions in each period.')
y[0] += 8

row('Headline — all time')
for i, (t, s) in enumerate([('Events', 'events'), ('Participants', 'participants'), ('Voters', 'voters'), ('Votes', 'votes'), ('Closed events', 'closed_events'), ('Abandoned (0 people)', 'abandoned_events')]):
    stat(t, 'totals', s, i * 4, 4)
y[0] += 4
row('Last 30 days')
for i, (t, s, d) in enumerate([('Events (30d)', 'events_last_30d', ''), ('Participants (30d)', 'participants_last_30d', ''), ('Voters (30d)', 'voters_last_30d', ''),
                               ('Closed (30d)', 'closed_events_last_30d', 'Events created in the last 30 days that are closed'), ('Active events (7d)', 'active_events_last_7d', 'Events opened by anyone in the last 7 days')]):
    stat(t, 'totals', s, i * 5 if i < 4 else 20, 5 if i < 4 else 4, desc=d)
y[0] += 4
row('Per month')
bars('Events created per month', 'events', 'Events', 0, 12, 'blue'); bars('Voters per month', 'voters', 'Voters', 12, 12, 'purple'); y[0] += 8
bars('Votes per month', 'votes', 'Votes', 0, 12, 'orange'); bars('Closed events per month (by creation month)', 'closed_events', 'Closed', 12, 12, 'green'); y[0] += 8
row('Funnel and group size')
bargauge('Event funnel (events)', 'funnel', [('stage', 'Stage', 'string'), ('events', 'Events', 'number')], 0, 8)
bargauge('Event funnel (% of created)', 'funnel', [('stage', 'Stage', 'string'), ('pct_of_created', '% of created', 'number')], 8, 8, unit='percent')
bargauge('People per event', 'participant_distribution', [('participants', 'People', 'string'), ('events', 'Events', 'number')], 16, 8)
y[0] += 8
row('Event quality')
for i, (t, s, u) in enumerate([('Avg people / event', 'avg_participants_per_event', 'short'), ('Avg people when shared', 'avg_participants_when_shared', 'short'), ('Median people / event', 'median_participants_per_event', 'short'),
                               ('Median hours to 2nd person', 'median_hours_to_second_participant', 'h'), ('Close rate', 'close_rate_pct', 'percent'), ('Close rate (2+ voters)', 'close_rate_when_2plus_voters_pct', 'percent')]):
    stat(t, 'quality', s, i * 4, 4, unit=u)
y[0] += 4
row('Feature usage')
table('Features used (share of events)', 'features', [('feature', 'Feature', 'string'), ('events', 'Events', 'number'), ('pct_of_events', '% of events', 'number')], 0, 12)
table('Vote types', 'vote_types', [('vote_type', 'Vote type', 'string'), ('votes', 'Votes', 'number'), ('pct_of_votes', '% of votes', 'number')], 12, 12)
y[0] += 8

# --- visitors (Cloudflare Web Analytics; follows the dashboard time range) ---
CF_DS = {'type': 'yesoreyeram-infinity-datasource', 'uid': 'whenwemeet-cloudflare'}
def cf_target(fields, cols, extra='', limit=10, order='count_DESC', dataset='rumPageloadEventsAdaptiveGroups'):
    query = ('query($a:String!,$s:String!,$f:Time!,$t:Time!){viewer{accounts(filter:{accountTag:$a}){'
             f'g: {dataset}(limit:{limit}, orderBy:[{order}], '
             'filter:{siteTag:$s, datetime_geq:$f, datetime_leq:$t' + extra + '}){' + fields + '}}}}')
    body = json.dumps({'query': query, 'variables': {'a': CF_ACCOUNT, 's': CF_SITE_TAG,
                       'f': '${__from:date:iso}', 't': '${__to:date:iso}'}})
    return {'refId': 'A', 'datasource': CF_DS, 'type': 'json', 'source': 'url', 'parser': 'backend', 'format': 'table',
            'url': 'https://api.cloudflare.com/client/v4/graphql',
            'url_options': {'method': 'POST', 'data': body, 'body_type': 'raw', 'body_content_type': 'application/json'},
            'root_selector': 'data.viewer.accounts[0].g',
            'columns': [{'selector': sel, 'text': t, 'type': ty} for sel, t, ty in cols]}
def cf_panel(kind, title, target, x, w, h=8, desc='', **extra):
    p = {'type': kind, 'title': title, 'id': nid(), 'datasource': CF_DS, 'description': desc,
         'gridPos': {'h': h, 'w': w, 'x': x, 'y': y[0]}, 'targets': [target], 'fieldConfig': {'defaults': {}, 'overrides': []}}
    p.update(extra); panels.append(p)
if CF_TOKEN and CF_ACCOUNT:
    SAMPLED = 'Cloudflare Web Analytics, sampled at low traffic, so small counts are estimates. Uses the dashboard time range.'
    row('Visitors (Cloudflare Web Analytics)')
    stat_opts = {'options': {'reduceOptions': {'calcs': ['lastNotNull'], 'fields': '', 'values': False}, 'colorMode': 'value', 'graphMode': 'none', 'textMode': 'value', 'justifyMode': 'center'}}
    cf_panel('stat', 'Visits', cf_target('sum{visits}', [('sum.visits', 'Visits', 'number')], limit=1, order='count_DESC'), 0, 6, 4, SAMPLED, **stat_opts)
    cf_panel('stat', 'Page views', cf_target('count', [('count', 'Page views', 'number')], limit=1), 6, 6, 4, SAMPLED, **stat_opts)
    cf_panel('stat', 'Event page views', cf_target('count', [('count', 'Event page views', 'number')], extra=', requestPath_like:"/e/%"', limit=1), 12, 6, 4,
             'Views of /e/... event pages (people opening a shared event). ' + SAMPLED, **stat_opts)
    cf_panel('stat', 'Share-link views', cf_target('count', [('count', 'Share-link views', 'number')], extra=', requestPath_like:"/s/%"', limit=1), 18, 6, 4,
             'Views of /s/... short share links. ' + SAMPLED, **stat_opts)
    y[0] += 4
    cf_panel('timeseries', 'Visits per day', cf_target('count sum{visits} dimensions{date}',
             [('dimensions.date', 'Day', 'timestamp'), ('sum.visits', 'Visits', 'number'), ('count', 'Page views', 'number')], limit=1000, order='date_ASC'),
             0, 24, 8, SAMPLED, options={'legend': {'showLegend': True, 'displayMode': 'list', 'placement': 'bottom'}, 'tooltip': {'mode': 'multi'}})
    y[0] += 8
    tbl = {'options': {'showHeader': True, 'cellHeight': 'sm'}}
    cf_panel('table', 'Where visitors come from', cf_target('count sum{visits} dimensions{refererHost}',
             [('dimensions.refererHost', 'Referrer (empty = direct/app)', 'string'), ('sum.visits', 'Visits', 'number')], order='sum_visits_DESC'), 0, 8, 8, SAMPLED, **tbl)
    cf_panel('table', 'Countries', cf_target('count sum{visits} dimensions{countryName}',
             [('dimensions.countryName', 'Country', 'string'), ('sum.visits', 'Visits', 'number')], order='sum_visits_DESC'), 8, 8, 8, SAMPLED, **tbl)
    cf_panel('table', 'Devices and browsers', cf_target('count dimensions{deviceType userAgentBrowser}',
             [('dimensions.deviceType', 'Device', 'string'), ('dimensions.userAgentBrowser', 'Browser', 'string'), ('count', 'Page views', 'number')]), 16, 8, 8, SAMPLED, **tbl)
    y[0] += 8
    cf_panel('table', 'Top pages', cf_target('count dimensions{requestPath}',
             [('dimensions.requestPath', 'Path', 'string'), ('count', 'Page views', 'number')], limit=15), 0, 12, 8, SAMPLED, **tbl)
    cf_panel('table', 'Page speed (p75)', cf_target('count quantiles{largestContentfulPaintP75 firstInputDelayP75 interactionToNextPaintP75} dimensions{deviceType}',
             [('dimensions.deviceType', 'Device', 'string'), ('quantiles.largestContentfulPaintP75', 'LCP p75', 'number'),
              ('quantiles.interactionToNextPaintP75', 'INP p75', 'number'), ('count', 'Page loads', 'number')],
             dataset='rumWebVitalsEventsAdaptiveGroups'), 12, 12, 8,
             'Core Web Vitals from real visitors (75th percentile). Good: LCP under 2.5 s, INP under 200 ms.',
             options=tbl['options'], fieldConfig={'defaults': {}, 'overrides': [
                 {'matcher': {'id': 'byName', 'options': n}, 'properties': [{'id': 'unit', 'value': 'µs'}]} for n in ('LCP p75', 'INP p75')]})
    y[0] += 8

TEMPLATING = {'list': [{
    'name': 'bucket', 'label': 'Group by', 'type': 'custom', 'query': 'day,week,month,year',
    'current': {'text': 'week', 'value': 'week'}, 'hide': 0, 'includeAll': False, 'multi': False,
    'options': [{'text': v, 'value': v, 'selected': v == 'week'} for v in ('day', 'week', 'month', 'year')],
}]}

dash = {'uid': 'whenwemeet-product', 'title': 'whenwemeet — product', 'tags': ['whenwemeet'], 'timezone': 'browser',
        'refresh': '1h', 'time': {'from': 'now-90d', 'to': 'now'}, 'schemaVersion': 39, 'editable': True,
        'description': 'Aggregate product metrics from https://whenwemeet.io/api/stats (no personal data). Smoke-test events excluded.',
        'panels': panels, 'templating': TEMPLATING}
res = call('POST', '/api/dashboards/db', {'dashboard': dash, 'folderUid': 'whenwemeet', 'overwrite': True, 'message': 'Created by Claude Code'})
print({k: res.get(k) for k in ('status', 'uid', 'url', 'message', '_status')}, 'panels:', len([p for p in panels if p['type'] != 'row']))
