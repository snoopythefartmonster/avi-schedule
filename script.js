/* ============================================================
   MY SCHEDULER — script.js
   Everything is saved in the browser's localStorage, so your
   events and tasks stick around after you close the tab (but
   only in this browser, on this device).
   ============================================================ */

/* ---------- Google Calendar config ----------
   Replace these with your own values from Google Cloud Console.
   The API key and Client ID are meant to be visible in client-side
   code, but for safety restrict them (by URL / API) once things work. */
const GOOGLE_API_KEY   = 'AIzaSyAAS0HyYKONXGpIohZiKr6dJYdnfB9bknc';
const GOOGLE_CLIENT_ID = '782960785666-ufand78gqe0np8cgf9g19of3cdp6b9l5.apps.googleusercontent.com';
const GOOGLE_CALENDAR_ID = 'avantikakumar03@gmail.com';
const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/calendar.readonly';

let gapiInited = false;
let gisInited = false;
let tokenClient = null;
let googleConnected = false;
let googleEvents = {};   // same shape as `events`, but read-only and pulled from Google

/* ---------- State ---------- */
let currentDate = new Date();           // which month is showing
let selectedDateKey = null;             // "YYYY-MM-DD" of the clicked day

let events = loadFromStorage('scheduler_events', {});   // { "2026-07-29": [ {id, title, time, notes, color} ] }
let tasks  = loadFromStorage('scheduler_tasks', []);     // [ {id, label, done} ]
let weeklyTasks = loadFromStorage('scheduler_weekly_tasks', {}); // { "2026-07-29": [ {id, label, done} ] } — keyed by specific date, separate from monthly view

let currentWeekStart = startOfWeek(new Date()); // the Sunday of the week currently showing

/* ---------- Storage helpers ---------- */
function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.error('Could not read', key, e);
    return fallback;
  }
}

function saveEvents() {
  localStorage.setItem('scheduler_events', JSON.stringify(events));
}

function saveTasks() {
  localStorage.setItem('scheduler_tasks', JSON.stringify(tasks));
}

function saveWeeklyTasks() {
  localStorage.setItem('scheduler_weekly_tasks', JSON.stringify(weeklyTasks));
}

/* ---------- Date helpers ---------- */
function dateKey(year, month, day) {
  // Always produces "YYYY-MM-DD" with zero-padding
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
         a.getMonth() === b.getMonth() &&
         a.getDate() === b.getDate();
}

function startOfWeek(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // roll back to Monday
  return d;
}

function getEventsForDay(key) {
  const local = events[key] || [];
  const google = googleEvents[key] || [];
  return local.concat(google);
}

/* ---------- DOM references ---------- */
const monthLabel      = document.getElementById('monthLabel');
const calendarGrid     = document.getElementById('calendarGrid');
const selectedDateLabel = document.getElementById('selectedDateLabel');
const eventList        = document.getElementById('eventList');
const addEventBtn      = document.getElementById('addEventBtn');
const taskForm          = document.getElementById('taskForm');
const taskInput         = document.getElementById('taskInput');
const taskList          = document.getElementById('taskList');

const googleConnectBtn = document.getElementById('googleConnectBtn');
const googleStatus     = document.getElementById('googleStatus');

const eventModal   = document.getElementById('eventModal');
const eventForm     = document.getElementById('eventForm');
const eventTitleEl  = document.getElementById('eventTitle');
const eventTimeEl   = document.getElementById('eventTime');
const eventNotesEl  = document.getElementById('eventNotes');
const eventColorEl  = document.getElementById('eventColor');
const cancelEventBtn = document.getElementById('cancelEventBtn');

/* ============================================================
   CALENDAR RENDERING
   ============================================================ */
function renderCalendar() {
  const year  = currentDate.getFullYear();
  const month = currentDate.getMonth();

  monthLabel.textContent = currentDate.toLocaleDateString('en-US', {
    month: 'long', year: 'numeric'
  });

  calendarGrid.innerHTML = '';

  const firstOfMonth = new Date(year, month, 1);
  const startWeekday = (firstOfMonth.getDay() + 6) % 7;  // shift so Monday = 0, Sunday = 6
  const daysInMonth   = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const today = new Date();
  const totalCells = 42; // 6 rows x 7 days, keeps the grid a consistent size

  for (let i = 0; i < totalCells; i++) {
    const cell = document.createElement('div');
    cell.className = 'day-cell';

    let cellYear = year, cellMonth = month, cellDay;

    if (i < startWeekday) {
      // Leading days from previous month
      cellDay = daysInPrevMonth - startWeekday + i + 1;
      cellMonth = month - 1;
      cell.classList.add('outside');
    } else if (i >= startWeekday + daysInMonth) {
      // Trailing days from next month
      cellDay = i - (startWeekday + daysInMonth) + 1;
      cellMonth = month + 1;
      cell.classList.add('outside');
    } else {
      cellDay = i - startWeekday + 1;
    }

    // Normalize month rollover (e.g. month = -1 or 12)
    const normalized = new Date(cellYear, cellMonth, cellDay);
    const key = dateKey(normalized.getFullYear(), normalized.getMonth(), normalized.getDate());

    if (isSameDay(normalized, today)) cell.classList.add('today');
    if (key === selectedDateKey) cell.classList.add('selected');

    const numberEl = document.createElement('div');
    numberEl.className = 'day-number';
    numberEl.textContent = normalized.getDate();
    cell.appendChild(numberEl);

    // Event chips showing name + time (local + Google combined)
    const dayEvents = getEventsForDay(key)
      .slice()
      .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));

    if (dayEvents.length > 0) cell.classList.add('has-events');

    const MAX_CHIPS = 3;
    dayEvents.slice(0, MAX_CHIPS).forEach(ev => {
      const chip = document.createElement('div');
      chip.className = `day-chip chip-${ev.color}`;
      chip.title = ev.title; // full title on hover
      chip.innerHTML = escapeHtml(ev.title) + (ev.time ? `<span class="chip-time">${formatTime(ev.time)}</span>` : '');
      cell.appendChild(chip);
    });

    if (dayEvents.length > MAX_CHIPS) {
      const more = document.createElement('div');
      more.className = 'day-chip-more';
      more.textContent = `+${dayEvents.length - MAX_CHIPS} more`;
      cell.appendChild(more);
    }

    cell.addEventListener('click', () => selectDate(key));
    calendarGrid.appendChild(cell);
  }
}

/* ============================================================
   SELECTED DAY + EVENT LIST
   ============================================================ */
function selectDate(key) {
  selectedDateKey = key;
  renderCalendar();
  renderEventList();
}

function renderEventList() {
  if (!selectedDateKey) {
    selectedDateLabel.textContent = 'Pick a day on the calendar';
    eventList.innerHTML = '';
    return;
  }

  const [y, m, d] = selectedDateKey.split('-').map(Number);
  const niceDate = new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric'
  });
  selectedDateLabel.textContent = niceDate;

  const dayEvents = getEventsForDay(selectedDateKey);
  eventList.innerHTML = '';

  if (dayEvents.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted';
    li.textContent = 'No events yet.';
    eventList.appendChild(li);
    return;
  }

  // Show earliest time first; events without a time go last
  dayEvents
    .slice()
    .sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'))
    .forEach(ev => {
      const li = document.createElement('li');
      li.className = 'event-item';

      const dot = document.createElement('span');
      dot.className = `tag-dot dot-${ev.color}`;
      li.appendChild(dot);

      const textWrap = document.createElement('div');
      textWrap.className = 'event-text';
      textWrap.innerHTML = `${escapeHtml(ev.title)}` +
        (ev.time ? `<span class="event-time">${formatTime(ev.time)}</span>` : '');
      li.appendChild(textWrap);

      if (ev.source === 'google') {
        const badge = document.createElement('span');
        badge.className = 'muted';
        badge.style.fontSize = '0.7rem';
        badge.textContent = 'Google';
        li.appendChild(badge);
      } else {
        const del = document.createElement('button');
        del.className = 'delete-btn';
        del.textContent = '✕';
        del.addEventListener('click', () => deleteEvent(selectedDateKey, ev.id));
        li.appendChild(del);
      }

      eventList.appendChild(li);
    });
}

function deleteEvent(key, id) {
  events[key] = (events[key] || []).filter(ev => ev.id !== id);
  if (events[key].length === 0) delete events[key];
  saveEvents();
  renderCalendar();
  renderEventList();
}

function formatTime(time24) {
  const [h, m] = time24.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/* ============================================================
   ADD EVENT MODAL
   ============================================================ */
addEventBtn.addEventListener('click', () => {
  if (!selectedDateKey) {
    alert('Pick a day on the calendar first.');
    return;
  }
  eventForm.reset();
  eventModal.classList.remove('hidden');
  eventTitleEl.focus();
});

cancelEventBtn.addEventListener('click', () => {
  eventModal.classList.add('hidden');
});

eventForm.addEventListener('submit', (e) => {
  e.preventDefault();

  const newEvent = {
    id: Date.now().toString(),
    title: eventTitleEl.value.trim(),
    time: eventTimeEl.value,
    notes: eventNotesEl.value.trim(),
    color: eventColorEl.value
  };

  if (!events[selectedDateKey]) events[selectedDateKey] = [];
  events[selectedDateKey].push(newEvent);
  saveEvents();

  eventModal.classList.add('hidden');
  renderCalendar();
  renderEventList();
});

/* ============================================================
   TASKS (not tied to a specific date)
   ============================================================ */
function renderTasks() {
  taskList.innerHTML = '';
  tasks.forEach(task => {
    const li = document.createElement('li');
    li.className = 'task-item' + (task.done ? ' done' : '');

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = task.done;
    checkbox.addEventListener('change', () => {
      task.done = checkbox.checked;
      saveTasks();
      renderTasks();
    });
    li.appendChild(checkbox);

    const label = document.createElement('span');
    label.className = 'task-label';
    label.textContent = task.label;
    li.appendChild(label);

    const del = document.createElement('button');
    del.className = 'delete-btn';
    del.textContent = '✕';
    del.addEventListener('click', () => {
      tasks = tasks.filter(t => t.id !== task.id);
      saveTasks();
      renderTasks();
    });
    li.appendChild(del);

    taskList.appendChild(li);
  });
}

taskForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const label = taskInput.value.trim();
  if (!label) return;

  tasks.push({ id: Date.now().toString(), label, done: false });
  saveTasks();
  taskInput.value = '';
  renderTasks();
});

/* ============================================================
   MONTH NAVIGATION
   ============================================================ */
document.getElementById('prevMonth').addEventListener('click', () => {
  currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1);
  renderCalendar();
  if (googleConnected) fetchGoogleEvents();
});

document.getElementById('nextMonth').addEventListener('click', () => {
  currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1);
  renderCalendar();
  if (googleConnected) fetchGoogleEvents();
});

document.getElementById('todayBtn').addEventListener('click', () => {
  currentDate = new Date();
  renderCalendar();
  if (googleConnected) fetchGoogleEvents();
});

/* ============================================================
   GOOGLE CALENDAR (read-only)
   ============================================================
   Flow:
   1. Both Google scripts load and call gapiLoaded() / gisLoaded()
   2. Once both are ready, the Connect button is enabled
   3. Clicking Connect asks Google for permission (a popup)
   4. Once granted, we fetch this month's events and merge them in
   ============================================================ */

function gapiLoaded() {
  gapi.load('client', initGapiClient);
}

async function initGapiClient() {
  await gapi.client.init({
    apiKey: GOOGLE_API_KEY,
    discoveryDocs: ['https://www.googleapis.com/discovery/v1/apis/calendar/v3/rest'],
  });
  gapiInited = true;
  maybeEnableGoogleButton();
}

function gisLoaded() {
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: GOOGLE_SCOPES,
    callback: '', // set right before requesting a token, see connectGoogle()
  });
  gisInited = true;
  maybeEnableGoogleButton();
}

function maybeEnableGoogleButton() {
  if (gapiInited && gisInited) {
    googleConnectBtn.disabled = false;
  }
}

googleConnectBtn.disabled = true; // enabled once both libraries finish loading
googleConnectBtn.addEventListener('click', connectGoogle);

function connectGoogle() {
  tokenClient.callback = async (resp) => {
    if (resp.error) {
      googleStatus.textContent = 'Connection failed — try again.';
      return;
    }
    googleConnected = true;
    googleStatus.textContent = `Connected (${GOOGLE_CALENDAR_ID})`;
    googleConnectBtn.textContent = 'Refresh Google events';
    await fetchGoogleEvents();
  };

  // If we already have a token, skip the consent screen; otherwise show it
  if (gapi.client.getToken() === null) {
    tokenClient.requestAccessToken({ prompt: 'consent' });
  } else {
    tokenClient.requestAccessToken({ prompt: '' });
  }
}

async function fetchGoogleEvents() {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const timeMin = new Date(year, month, 1).toISOString();
  const timeMax = new Date(year, month + 1, 1).toISOString();

  try {
    const response = await gapi.client.calendar.events.list({
      calendarId: GOOGLE_CALENDAR_ID,
      timeMin,
      timeMax,
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 250,
    });

    const items = response.result.items || [];
    googleEvents = {}; // rebuild fresh each fetch so removed events disappear too

    items.forEach(item => {
      // All-day events use "date"; timed events use "dateTime"
      const startStr = item.start.dateTime || item.start.date;
      const dt = new Date(startStr);
      const key = dateKey(dt.getFullYear(), dt.getMonth(), dt.getDate());

      const time = item.start.dateTime
        ? item.start.dateTime.substring(11, 16) // "HH:MM"
        : '';

      if (!googleEvents[key]) googleEvents[key] = [];
      googleEvents[key].push({
        id: 'g-' + item.id,
        title: item.summary || '(untitled event)',
        time,
        notes: item.description || '',
        color: 'google',
        source: 'google',
      });
    });

    renderCalendar();
    renderEventList();
  } catch (err) {
    console.error('Failed to fetch Google Calendar events', err);
    googleStatus.textContent = 'Could not load events — try reconnecting.';
  }
}

/* ============================================================
   VIEW TABS (Month / Week / Day)
   ============================================================ */
const tabMonth  = document.getElementById('tabMonth');
const tabWeek   = document.getElementById('tabWeek');
const tabDay    = document.getElementById('tabDay');
const monthView = document.getElementById('monthView');
const weekView  = document.getElementById('weekView');
const dayView   = document.getElementById('dayView');

tabMonth.addEventListener('click', () => switchView('month'));
tabWeek.addEventListener('click', () => switchView('week'));
tabDay.addEventListener('click', () => switchView('day'));

function switchView(which) {
  monthView.classList.toggle('hidden', which !== 'month');
  weekView.classList.toggle('hidden', which !== 'week');
  dayView.classList.toggle('hidden', which !== 'day');
  tabMonth.classList.toggle('active', which === 'month');
  tabWeek.classList.toggle('active', which === 'week');
  tabDay.classList.toggle('active', which === 'day');
  if (which === 'week') renderWeekView();
  if (which === 'day') renderDayView();
}

/* ============================================================
   WEEK VIEW — pill grid matching the month calendar's look.
   Tasks are added via a modal (opened by each day's + button)
   rather than an inline form, and are separate from month events.
   ============================================================ */
const weekLabel = document.getElementById('weekLabel');
const weekGrid  = document.getElementById('weekGrid');

const weekTaskModal    = document.getElementById('weekTaskModal');
const weekTaskForm     = document.getElementById('weekTaskForm');
const weekTaskInput    = document.getElementById('weekTaskInput');
const cancelWeekTaskBtn = document.getElementById('cancelWeekTaskBtn');

let activeWeekTaskDayKey = null; // which day's "+" button was clicked

function renderWeekView() {
  const weekEnd = new Date(currentWeekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);

  const fmt = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  weekLabel.textContent = `${fmt(currentWeekStart)} – ${fmt(weekEnd)}`;

  renderWeekGrid();
}

function buildTaskPillList(key) {
  const list = document.createElement('ul');
  list.className = 'week-task-list';
  (weeklyTasks[key] || []).forEach(task => {
    const li = document.createElement('li');
    li.className = 'week-task-pill' + (task.done ? ' done' : '');

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = task.done;
    checkbox.addEventListener('change', () => {
      task.done = checkbox.checked;
      saveWeeklyTasks();
      renderWeekGrid();
      renderDayView();
    });
    li.appendChild(checkbox);

    const label = document.createElement('span');
    label.className = 'wd-chip-label';
    label.textContent = task.label;
    label.title = task.label;
    li.appendChild(label);

    const del = document.createElement('button');
    del.className = 'delete-btn';
    del.textContent = '✕';
    del.addEventListener('click', () => {
      weeklyTasks[key] = weeklyTasks[key].filter(t => t.id !== task.id);
      saveWeeklyTasks();
      renderWeekGrid();
      renderDayView();
    });
    li.appendChild(del);

    list.appendChild(li);
  });
  return list;
}

function renderWeekGrid() {
  weekGrid.innerHTML = '';
  const today = new Date();

  for (let i = 0; i < 7; i++) {
    const day = new Date(currentWeekStart);
    day.setDate(day.getDate() + i);
    const key = dateKey(day.getFullYear(), day.getMonth(), day.getDate());

    const col = document.createElement('div');
    col.className = 'week-day-col' + (isSameDay(day, today) ? ' is-today' : '');

    const headingRow = document.createElement('div');
    headingRow.className = 'week-day-heading-row';

    const heading = document.createElement('div');
    heading.className = 'week-day-heading';
    heading.innerHTML = `<span class="wd-name">${day.toLocaleDateString('en-US', { weekday: 'short' })}</span><span class="wd-num">${day.getDate()}</span>`;
    headingRow.appendChild(heading);

    const addBtn = document.createElement('button');
    addBtn.className = 'week-add-btn';
    addBtn.type = 'button';
    addBtn.textContent = '+';
    addBtn.setAttribute('aria-label', `Add task for ${day.toLocaleDateString('en-US', { weekday: 'long' })}`);
    addBtn.addEventListener('click', () => openWeekTaskModal(key));
    headingRow.appendChild(addBtn);

    col.appendChild(headingRow);
    col.appendChild(buildTaskPillList(key));

    weekGrid.appendChild(col);
  }
}

function openWeekTaskModal(key) {
  activeWeekTaskDayKey = key;
  weekTaskForm.reset();
  weekTaskModal.classList.remove('hidden');
  weekTaskInput.focus();
}

cancelWeekTaskBtn.addEventListener('click', () => {
  weekTaskModal.classList.add('hidden');
});

weekTaskForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const label = weekTaskInput.value.trim();
  if (!label || !activeWeekTaskDayKey) return;

  if (!weeklyTasks[activeWeekTaskDayKey]) weeklyTasks[activeWeekTaskDayKey] = [];
  weeklyTasks[activeWeekTaskDayKey].push({ id: Date.now().toString(), label, done: false });
  saveWeeklyTasks();

  weekTaskModal.classList.add('hidden');
  renderWeekGrid();
  renderDayView();
});

document.getElementById('prevWeek').addEventListener('click', () => {
  currentWeekStart.setDate(currentWeekStart.getDate() - 7);
  renderWeekView();
});

document.getElementById('nextWeek').addEventListener('click', () => {
  currentWeekStart.setDate(currentWeekStart.getDate() + 7);
  renderWeekView();
});

document.getElementById('thisWeekBtn').addEventListener('click', () => {
  currentWeekStart = startOfWeek(new Date());
  renderWeekView();
});

/* ============================================================
   DAY VIEW — a single day, synced with Week's task data
   (NOT with the month calendar's events)
   ============================================================ */
const dayLabel     = document.getElementById('dayLabel');
const dayCard      = document.getElementById('dayCard');
let currentDayDate = new Date();

function renderDayView() {
  const key = dateKey(currentDayDate.getFullYear(), currentDayDate.getMonth(), currentDayDate.getDate());
  const isToday = isSameDay(currentDayDate, new Date());

  dayLabel.textContent = currentDayDate.toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric'
  });

  dayCard.innerHTML = '';
  dayCard.classList.toggle('is-today', isToday);

  const headingRow = document.createElement('div');
  headingRow.className = 'day-card-heading-row';

  const heading = document.createElement('div');
  heading.className = 'day-card-heading';
  heading.innerHTML = `<span class="dc-name">${currentDayDate.toLocaleDateString('en-US', { weekday: 'short' })}</span><span class="dc-num">${currentDayDate.getDate()}</span>`;
  headingRow.appendChild(heading);

  const addBtn = document.createElement('button');
  addBtn.className = 'week-add-btn';
  addBtn.type = 'button';
  addBtn.textContent = '+';
  addBtn.setAttribute('aria-label', 'Add task for this day');
  addBtn.addEventListener('click', () => openWeekTaskModal(key));
  headingRow.appendChild(addBtn);

  dayCard.appendChild(headingRow);
  dayCard.appendChild(buildTaskPillList(key));
}

document.getElementById('prevDay').addEventListener('click', () => {
  currentDayDate.setDate(currentDayDate.getDate() - 1);
  renderDayView();
});

document.getElementById('nextDay').addEventListener('click', () => {
  currentDayDate.setDate(currentDayDate.getDate() + 1);
  renderDayView();
});

document.getElementById('todayDayBtn').addEventListener('click', () => {
  currentDayDate = new Date();
  renderDayView();
});

/* ============================================================
   STICKY NOTES — freeform colored notes, shown on the Week view.
   Added via a modal, opened by the round + button in the panel
   header. Color is picked via visible swatch buttons.
   ============================================================ */
const noteModal        = document.getElementById('noteModal');
const noteForm         = document.getElementById('noteForm');
const noteText         = document.getElementById('noteText');
const noteColorPicker  = document.getElementById('noteColorPicker');
const noteList         = document.getElementById('noteList');
const openNoteModalBtn = document.getElementById('openNoteModalBtn');
const cancelNoteBtn    = document.getElementById('cancelNoteBtn');

let notes = loadFromStorage('scheduler_notes', []); // [ {id, text, color} ]
let selectedNoteColor = 'clay'; // matches the swatch marked "active" in the HTML

noteColorPicker.querySelectorAll('.color-swatch').forEach(swatch => {
  swatch.addEventListener('click', () => {
    selectedNoteColor = swatch.dataset.color;
    noteColorPicker.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
    swatch.classList.add('active');
  });
});

openNoteModalBtn.addEventListener('click', () => {
  noteForm.reset();
  selectedNoteColor = 'clay';
  noteColorPicker.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
  noteColorPicker.querySelector('[data-color="clay"]').classList.add('active');
  noteModal.classList.remove('hidden');
  noteText.focus();
});

cancelNoteBtn.addEventListener('click', () => {
  noteModal.classList.add('hidden');
});

function saveNotes() {
  localStorage.setItem('scheduler_notes', JSON.stringify(notes));
}

function renderNotes() {
  noteList.innerHTML = '';
  notes.forEach(note => {
    const li = document.createElement('li');
    li.className = `note-card note-${note.color}`;

    const del = document.createElement('button');
    del.className = 'delete-btn';
    del.textContent = '✕';
    del.addEventListener('click', () => {
      notes = notes.filter(n => n.id !== note.id);
      saveNotes();
      renderNotes();
    });
    li.appendChild(del);

    const text = document.createElement('div');
    text.textContent = note.text;
    li.appendChild(text);

    noteList.appendChild(li);
  });
}

noteForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = noteText.value.trim();
  if (!text) return;
  notes.push({ id: Date.now().toString(), text, color: selectedNoteColor });
  saveNotes();
  noteModal.classList.add('hidden');
  renderNotes();
});

/* ============================================================
   INITIAL RENDER
   ============================================================ */
renderCalendar();
renderTasks();
renderEventList();
renderNotes();
