// Opt-in, keyless historical reads only. Cache the response including known
// data-absence responses so a later offline comparison has the same inputs.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { number } = require('./openwec.js');
const base = 'https://api.openwec.com/api/v1/';

function source(directory, download = false, request = fetch) {
  async function get(route) {
    const url = base + route;
    const file = path.join(directory, encodeURIComponent(route) + '.openwec.json');
    let reply;
    if (fs.existsSync(file)) {
      reply = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (reply.url !== url) throw new Error('Unexpected cached URL for ' + route);
    } else {
      if (!download) throw new Error('No local record for ' + route + '. Run with --download first.');
      const response = await request(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'STINT/1.0 historical comparison' },
        redirect: 'error', signal: AbortSignal.timeout(45000),
      });
      if (![200, 404].includes(response.status)) throw new Error(route + ' HTTP ' + response.status);
      reply = { url, status: response.status, body: await response.json() };
    }
    const missing = reply.status === 404 && (
      (route.includes('/laps/') && /^No laps found for car /.test(reply.body?.detail)) ||
      (route.includes('/stints?') && /^No analytics data/.test(reply.body?.detail)));
    if (!missing && reply.status !== 200) throw new Error(route + ' HTTP ' + reply.status);
    if (!missing && (reply.body == null || typeof reply.body !== 'object'))
      throw new Error('Invalid OpenWEC payload for ' + route);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(reply), { flag: 'wx', mode: 0o600 });
    }
    return missing ? null : reply.body;
  }
  return {
    async daytona(info) {
      const components = new URL(info.source).pathname.split('/').map(decodeURIComponent);
      const event = components.find((p) => /^\d+_Daytona International Speedway$/.test(p));
      const raw = components.find((p) => /^\d{12}_Race$/.test(p));
      if (info.kind !== 'race' || !event || !raw || !raw.startsWith(info.date.replaceAll('-', '')))
        throw new Error('Expected a dated Daytona race archive');
      const route = 'series/IMSA/seasons/' + info.date.slice(0, 4) + '/events';
      const events = (await get(route)).filter((e) => e.raw_id === event);
      if (events.length !== 1) throw new Error('Missing or ambiguous Daytona event');
      const sessions = await get(route + '/' + events[0].id + '/sessions');
      const races = sessions.filter((s) => s.session_type === 'Race' && s.name === 'Race' && s.snapshot_hour == null);
      const primary = races.filter((s) => s.raw_id === raw && s.imsa_series === 'WeatherTech');
      if (primary.length !== 1) throw new Error('Missing or ambiguous WeatherTech race');
      // Some classifications are filed under other races in the same event.
      // These are candidates for a full-field comparison only.
      return [primary[0], ...races.filter((s) => s.id !== primary[0].id)];
    },
    async session(id) {
      const session = await get('sessions/' + id);
      if (session.id !== id) throw new Error('Wrong OpenWEC session');
      return session;
    },
    results: (id) => get('sessions/' + id + '/results'),
    laps: (id, car) => get('sessions/' + id + '/laps/' + number(car)),
    stints: (id, car) => get('sessions/' + id + '/stints?car=' + number(car)),
  };
}

module.exports = { source };
