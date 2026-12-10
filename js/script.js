google.charts.load('current', { packages: ['timeline'] });
google.charts.setOnLoadCallback(() => {
    chartsReady = true;
    renderDashboard();
});

const people = [
    { id: 1, name: 'Andrei' },
    { id: 2, name: 'Maija' },
    { id: 3, name: 'Sonja' },
    { id: 4, name: 'Aapo' }
];
const CHANNEL_ID = '3613745';
const READ_KEY = 'GNUGWLDU09EX7YQ3';
let chartsReady = false;
let dashboardData = null;
const statusElement = document.getElementById('status');
const localDate = date => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const dayInput = document.getElementById('day');
const toTimeInput = document.getElementById('to-time');
dayInput.value = localDate(new Date());
toTimeInput.value = currentLocalTime();
dayInput.addEventListener('change', () => {
    toTimeInput.value = dayInput.value === localDate(new Date()) ? currentLocalTime() : '23:59';
});
document.getElementById('filters').addEventListener('submit', loadPeriod);
document.getElementById('person').addEventListener('change', renderDashboard);
document.getElementById('filters').requestSubmit();


function currentLocalTime() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function setStatus(message, isError) {
    statusElement.textContent = message;
    statusElement.classList.toggle('error', Boolean(isError));
}

function localDateTime(day, time) {
    const [year, month, date] = day.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    return new Date(year, month - 1, date, hour, minute, 0, 0);
}

function feedUrl(channelId, readKey, params) {
    const query = new URLSearchParams(params);
    if (readKey) query.set('api_key', readKey);
    return `https://api.thingspeak.com/channels/${encodeURIComponent(channelId)}/feeds.json?${query}`;
}

function lastFeedUrl(channelId, readKey) {
    const query = new URLSearchParams();
    if (readKey) query.set('api_key', readKey);
    return `https://api.thingspeak.com/channels/${encodeURIComponent(channelId)}/feeds/last.json?${query}`;
}

async function fetchThingSpeak(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`ThingSpeak palautti HTTP-virheen ${response.status}.`);
    const result = await response.json();
    if (result.errors && result.errors.length) throw new Error(result.errors.join(' '));
    return result;
}

async function fetchFeeds(url) {
    const result = await fetchThingSpeak(url);
    if (!Array.isArray(result.feeds)) throw new Error('ThingSpeak-vastauksesta puuttuvat syötetiedot.');
    return result.feeds;
}

async function fetchLastFeed(url) {
    const result = await fetchThingSpeak(url);
    if (!result || typeof result !== 'object' || !result.created_at) {
        throw new Error('ThingSpeak ei palauttanut viimeisintä merkintää.');
    }
    return result;
}

async function loadPeriod(event) {
    event.preventDefault();
    const day = document.getElementById('day').value;
    const fromTime = document.getElementById('from-time').value;
    const toTime = document.getElementById('to-time').value;
    const start = localDateTime(day, fromTime);
    const end = localDateTime(day, toTime);

    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
        setStatus('Valitse kelvollinen aikaväli. Päättymisajan on oltava aloitusajan jälkeen.', true);
        return;
    }

    setStatus('Haetaan ThingSpeak-tietoja…');
    document.getElementById('current-status').replaceChildren();
    document.getElementById('timeline').replaceChildren();
    dashboardData = null;

    const periodStart = start.toISOString();
    const periodEnd = end.toISOString();
    const previousEnd = new Date(start.getTime() - 1).toISOString();
    try {
        const [currentFeed, currentFeeds, previousFeeds, periodFeeds] = await Promise.all([
            fetchLastFeed(lastFeedUrl(CHANNEL_ID, READ_KEY)),
            fetchFeeds(feedUrl(CHANNEL_ID, READ_KEY, { results: '8000' })),
            fetchFeeds(feedUrl(CHANNEL_ID, READ_KEY, { end: previousEnd, results: '1' })),
            fetchFeeds(feedUrl(CHANNEL_ID, READ_KEY, {
                start: periodStart,
                end: periodEnd,
                results: '8000'
            }))
        ]);
        dashboardData = {
            ...buildDashboard(start, end, previousFeeds, periodFeeds),
            currentStatuses: buildCurrentStatuses(currentFeed, currentFeeds)
        };
        const unknownMinutes = dashboardData.people.reduce((sum, person) => sum + person.unknown, 0);
        setStatus(`Haettiin ${periodFeeds.length} päivitystä. ${unknownMinutes ? 'Osalta valittua aikaa ei ole tilatietoa.' : 'Tilatieto kattaa koko valitun aikavälin.'}`);
        renderDashboard();
    } catch (error) {
        setStatus(`ThingSpeak-tietojen haku epäonnistui: ${error.message}`, true);
    }
}

function buildDashboard(start, end, previousFeeds, periodFeeds) {
    const sorted = feeds => feeds
        .filter(feed => feed.created_at)
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const previous = sorted(previousFeeds).slice(-1)[0];
    const feeds = sorted(periodFeeds);
    const states = Object.fromEntries(people.map(person => {
        const value = previous && previous[`field${person.id}`];
        return [person.id, value === '0' || value === '1' ? Number(value) : null];
    }));
    const intervals = Object.fromEntries(people.map(person => [person.id, []]));
    const lastChangedAt = Object.fromEntries(people.map(person => [person.id, start]));

    function closeInterval(person, until) {
        const from = lastChangedAt[person.id];
        if (states[person.id] === null || until <= from) return;
        intervals[person.id].push({ state: states[person.id], start: from, end: until });
    }

    for (const feed of feeds) {
        const changedAt = new Date(feed.created_at);
        if (!Number.isFinite(changedAt.getTime())) continue;
        for (const person of people) {
            const raw = feed[`field${person.id}`];
            if (raw !== '0' && raw !== '1') continue;
            const nextState = Number(raw);
            if (states[person.id] === nextState) continue;

            closeInterval(person, changedAt);
            states[person.id] = nextState;
            lastChangedAt[person.id] = changedAt;
        }
    }

    for (const person of people) closeInterval(person, end);

    const summaries = people.map(person => {
        const known = intervals[person.id].reduce((sum, interval) => sum + interval.end.getTime() - interval.start.getTime(), 0);
        return { ...person, intervals: intervals[person.id], unknown: end - start - known };
    });
    return { start, end, people: summaries };
}

function buildCurrentStatuses(feed, recentFeeds) {
    const sorted = recentFeeds
        .filter(item => item.created_at)
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const historyStates = Object.fromEntries(people.map(person => [
        person.id,
        { state: null, since: null }
    ]));

    for (const item of sorted) {
        const changedAt = new Date(item.created_at);
        if (!Number.isFinite(changedAt.getTime())) continue;
        for (const person of people) {
            const raw = item[`field${person.id}`];
            if (raw !== '0' && raw !== '1') continue;
            const nextState = Number(raw);
            if (historyStates[person.id].state !== nextState) {
                historyStates[person.id] = {
                    state: nextState,
                    since: historyStates[person.id].state === null ? null : changedAt
                };
            }
        }
    }

    return people.map(person => {
        const raw = feed[`field${person.id}`];
        const state = raw === '0' || raw === '1' ? Number(raw) : null;
        const history = historyStates[person.id];
        return {
            ...person,
            state,
            since: state !== null && state === history.state ? history.since : null
        };
    });
}

function selectedPeople() {
    const selected = document.getElementById('person').value;
    return dashboardData.people.filter(person => selected === 'all' || String(person.id) === selected);
}

function renderDashboard() {
    if (!dashboardData) return;
    const chosen = selectedPeople();
    renderCurrentStatuses(chosen);
    if (chartsReady) {
        renderTimeline(chosen);
    }
}

function renderCurrentStatuses(chosen) {
    const container = document.getElementById('current-status');
    const currentById = new Map(dashboardData.currentStatuses.map(person => [person.id, person]));
    container.replaceChildren();

    for (const person of chosen) {
        const current = currentById.get(person.id);
        const card = document.createElement('article');
        card.className = 'status-card';
        const icon = document.createElement('span');
        icon.className = `status-icon ${current.state === 1 ? 'home' : current.state === 0 ? 'away' : ''}`;
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = current.state === 1 ? '🏠' : current.state === 0 ? '🚶' : '❔';
        const details = document.createElement('div');
        const name = document.createElement('p');
        name.className = 'status-name';
        name.textContent = person.name;
        const state = document.createElement('p');
        state.className = `status-state ${current.state === 1 ? 'state-home' : current.state === 0 ? 'state-away' : ''}`;
        state.textContent = current.state === 1 ? 'Kotona' : current.state === 0 ? 'Poissa' : 'Ei tilatietoa';
        const since = document.createElement('p');
        since.className = 'status-since';
        since.textContent = current.state === null
            ? 'Tilatietoa ei löytynyt.'
            : current.since
                ? `Tila alkoi ${current.since.toLocaleString('fi-FI')}`
                : 'Alkamisajankohta ei näy haetussa historiassa.';
        details.append(name, state, since);
        card.append(icon, details);
        container.append(card);
    }
}

function renderTimeline(chosen) {
    const container = document.getElementById('timeline');
    if (!chosen.some(person => person.intervals.length)) {
        container.replaceChildren();
        container.textContent = 'Valitulla aikavälillä ei ole tunnettua tilaa.';
        container.classList.add('empty');
        return;
    }
    container.classList.remove('empty');
    const table = new google.visualization.DataTable();
    table.addColumn({ type: 'string', label: 'Henkilö' });
    table.addColumn({ type: 'string', label: 'Tila' });
    table.addColumn({ type: 'string', role: 'style' });
    table.addColumn({ type: 'date', label: 'Alkaa' });
    table.addColumn({ type: 'date', label: 'Päättyy' });
    for (const person of chosen) {
        for (const interval of person.intervals) {
            table.addRow([
                person.name,
                interval.state === 1 ? 'Kotona' : 'Poissa',
                interval.state === 1 ? 'color: #20a477' : 'color: #e27a62',
                interval.start,
                interval.end,
            ]);
        }
    }
    const chart = new google.visualization.Timeline(container);
    chart.draw(table, {
        height: Math.max(300, chosen.length * 74 + 80),
        timeline: { showBarLabels: true, showRowLabels: true },
        hAxis: { format: 'HH:mm' },
        avoidOverlappingGridLines: false
    });
}
