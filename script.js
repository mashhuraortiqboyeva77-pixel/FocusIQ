const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const modes = all('#modes button');
const pages = all('nav button');
const photos = all('#photos button');

// Keep the uploaded image separate so timer updates stay small.
function read(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
let lastSaved = read('focusIQ');
const state = JSON.parse(lastSaved) || {
  minutes:[25,5,15], mode:0, remaining:1500000, end:0,
  subject:'SQL practice', subjects:['SQL practice','Mathematics','Reading','Writing'],
  sessions:[], goal:120, sound:true, photo:0, blur:0, brightness:100, transparency:77
};
let page = 0;
// Session timestamps are Unix milliseconds. Durations and away time are seconds.
const newId = () => crypto.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2);
state.tasks ??= [];
state.interrupted ??= [];
state.autoTrack ??= true;
state.desktopNotifications ??= false;
// Older profiles already use state.sound for the timer's on/off setting.
state.alarmTone ??= 'chime';
state.alarmVolume ??= 75;
state.alarmRepeats ??= 1;
state.active ??= null;
function session(start, seconds, subject, task = null) {
  return {
    session_id:newId(), task_id:task?.id ?? null, task_title:task?.title ?? '',
    subject, start_time:start, end_time:null, planned_duration:seconds,
    actual_duration:0, focus_rating:null, manual_distractions:0,
    tab_away_count:0, time_away_seconds:0, completion_status:'active', session_note:''
  };
}
// Older sessions are normalized for display only, leaving the saved records intact.
if (!state.mode && !state.active && (state.end || state.remaining<duration())) {
  const start = (state.end || Date.now()+state.remaining)-duration();
  state.active = session(start,duration()/1000,state.subject);
}

function activeSeconds() {
  const left = state.end ? state.end-Date.now() : state.remaining;
  return Math.max(0,state.active.planned_duration-Math.max(0,left)/1000);
}
function closeAway() {
  if (state.awaySince == null) return;
  if (state.active && state.end) {
    const elapsed = Math.max(0,Math.min(Date.now(),state.end)-state.awaySince);
    state.active.time_away_seconds += elapsed/1000;
  }
  state.awaySince = null;
}
function visibility() {
  if (!document.hidden) {
    restoreSavedState();
    updateBell();
    if (day(Date.now())!==today) progress();
    if (state.end && audio?.state !== 'running') prepareSound();
  }
  tick();
  if (!state.active || !state.end || !state.autoTrack) return;
  if (document.hidden) {
    if (state.awaySince != null) return;
    state.awaySince = Date.now();
    state.active.tab_away_count++;
  } else closeAway();
  save();
}
function finishSession(complete) {
  const item = state.active;
  if (!item) return;
  closeAway();
  item.actual_duration = complete ? item.planned_duration : activeSeconds();
  item.end_time = complete ? state.end : Date.now();
  item.completion_status = complete ? 'completed' : 'interrupted';
  state.active = null;
  if (complete) {
    // Record the timer once. The review only edits this saved session.
    if (state.sessions.some(saved => saved.session_id === item.session_id)) return;
    item.date = item.end_time;
    item.minutes = item.actual_duration/60;
    state.sessions.unshift(item);
    queueMicrotask(() => reviewSession(item));
  } else if (item.actual_duration>0 && !state.interrupted.some(saved => saved.session_id === item.session_id)) {
    state.interrupted.unshift(item);
  }
}

const ratings = ['😵 Very distracted','😕 Distracted','😐 Average','🙂 Focused','🤩 Deep focus'];
// A review can open in two windows at the same deadline. Dismissing either
// copy also closes the other one, including its Stop alarm control.
const reviews = window.BroadcastChannel && new BroadcastChannel('focusiq-review');
if (reviews) reviews.onmessage = event => {
  const dialog = $('#rating');
  if (dialog.open && dialog.dataset.session === event.data) dialog.close();
};
function reviewSession(item) {
  const dialog = $('#rating');
  dialog.dataset.session = item.session_id;
  const form = $('#review');
  const task = item.task_id && state.tasks.find(task => task.id === item.task_id);
  const question = $('#taskReview');
  form.reset();
  question.hidden = question.disabled = !task;
  $('#reviewTaskName').textContent = task?.title ?? '';
  $('#choices').replaceChildren();
  ratings.forEach((text,i) => {
    const label = document.createElement('label');
    label.innerHTML = '<input type="radio" name="score" value="'+(i+1)+'"><span>'+text+'</span>';
    $('#choices').append(label);
  });
  form.onsubmit = event => {
    event.preventDefault();
    if (!dialog.open) return;
    // Another window may have refreshed the saved objects while this form was open.
    const saved = state.sessions.find(row => row.session_id === item.session_id);
    if (!saved) return dialog.close();
    saved.focus_rating = Number(form.elements.score.value) || null;
    saved.session_note = form.querySelector('textarea').value.trim();
    const answer = form.elements.taskStatus.value;
    const currentTask = state.tasks.find(row => row.id === saved.task_id);
    if (currentTask && answer) setTaskDone(currentTask, answer === 'completed');
    dialog.close();
    render();
  };
  $('#skip').onclick = () => dialog.close();
  dialog.showModal();
  dialog.scrollTop = 0;
}
$('#manual').onclick = () => {
  tick();
  if (!state.active || !state.end) return;
  $('#manual b').textContent = ++state.active.manual_distractions;
  save();
};
$('#auto').onchange = event => {
  closeAway();
  state.autoTrack = event.target.checked;
  save();
};
function trackingUI() {
  $('#tracking').hidden = state.mode!==0;
  $('#manual').disabled = !state.active || !state.end;
  $('#manual b').textContent = state.active?.manual_distractions ?? 0;
  $('#auto').checked = state.autoTrack;
  $('#taskName').hidden = !state.active?.task_id;
  $('#taskName').textContent = state.active?.task_title || '';
}

// Derive task totals from session records so pausing or reloading never double-counts.
let completedFilter = false;
function elapsedText(seconds) {
  const whole = Math.floor(seconds);
  return whole<60 ? whole+' s' : format(Math.floor(whole/60))+' '+whole%60+' s';
}
// Sum the same deduplicated focus records as Insights once per list refresh.
const taskTotals = new Map();
function updateTotals() {
  for (const element of all('[data-total]')) {
    const id = element.dataset.total;
    const live = state.active?.task_id === id ? activeSeconds() : 0;
    element.textContent = elapsedText((taskTotals.get(id)||0)+live)+' spent';
  }
}
setInterval(() => { if (!document.hidden && page===3 && state.end) updateTotals(); },1000);
function editTask(task) {
  const form = $('#taskForm');
  const fields = form.elements;
  $('#taskHeading').textContent = task ? 'Edit task' : 'New task';
  $('#subjects').replaceChildren(...state.subjects.map(name => new Option(name,name)));
  fields.titleText.value = task?.title || '';
  fields.topic.value = task?.subject || state.subject;
  fields.deadline.value = task?.deadline || '';
  fields.priority.value = task?.priority || 'Medium';
  form.onsubmit = event => {
    event.preventDefault();
    const data = {
      title:fields.titleText.value.trim(), subject:fields.topic.value.trim(),
      deadline:fields.deadline.value, priority:fields.priority.value
    };
    if (!data.title || !data.subject) return;
    if (task) {
      const current = state.tasks.find(row => row.id === task.id);
      if (!current) {
        $('#taskDialog').close();
        return notify('This task was deleted in another window.');
      }
      Object.assign(current,data);
      if (state.active?.task_id===task.id) {
        state.active.task_title = data.title;
        state.active.subject = state.subject = data.subject;
      }
    } else {
      state.tasks.unshift({...data,id:newId(),done:false});
      completedFilter = false;
    }
    if (!state.subjects.includes(data.subject)) state.subjects.push(data.subject);
    $('#taskDialog').close();
    render();
  };
  $('#taskDialog').showModal();
}
$('#addTask').onclick = () => editTask();
$('#cancelTask').onclick = () => $('#taskDialog').close();
all('#filters button').forEach((button,i) => button.onclick = () => {
  completedFilter = i===1;
  showTasks();
});
function startTask(task) {
  if (state.active?.task_id === task.id) {
    page = 0;
    if (state.end) render();
    else $('#start').click();
    return;
  }
  if ((state.active || state.end || state.remaining<duration()) &&
      !confirm('End the current timer and start this task? Focus time will be kept.')) return;
  reset(0);
  state.subject = task.subject;
  state.active = session(Date.now(),duration()/1000,task.subject,task);
  page = 0;
  $('#start').click();
}
// Both the checkbox and the session review change only the task's status.
function setTaskDone(task, done) {
  if (task.done === done) return;
  task.done = done;
  if (done) notify('Task completed', true);
}
function showTasks(records = Insights.records(state)) {
  taskTotals.clear();
  for (const {task_id,actual_duration} of records) {
    if (task_id) taskTotals.set(task_id,(taskTotals.get(task_id)||0)+actual_duration);
  }
  select(all('#filters button'),Number(completedFilter));
  const list = $('#taskList');
  list.replaceChildren();
  for (const task of state.tasks.filter(task => task.done===completedFilter)) {
    const entry = document.createElement('article');
    entry.innerHTML = `<div class="taskLine"><label class="taskCheck"><input type="checkbox"></label><b></b><small></small></div>
      <p></p><div class="taskLine"><span></span><button>Focus</button><button>Edit</button><button>Delete</button></div>`;
    const get = selector => entry.querySelector(selector);
    get('b').textContent = task.title;
    get('p').textContent = task.subject + (task.deadline ? ' · Due '+task.deadline : '');
    get('small').className = get('small').textContent = task.priority;
    get('span').dataset.total = task.id;
    const check = get('input');
    check.checked = task.done;
    check.setAttribute('aria-label',(task.done?'Reopen ':'Complete ')+task.title);
    check.onchange = () => {
      if (state.active?.task_id===task.id) reset();
      setTaskDone(task, check.checked);
      render();
    };
    const [focus,edit,remove] = entry.querySelectorAll('button');
    focus.hidden = task.done;
    if (state.active?.task_id===task.id) focus.textContent = state.end?'Timer':'Resume';
    focus.onclick = () => startTask(task);
    edit.onclick = () => editTask(task);
    remove.onclick = () => {
      if (!confirm('Delete “'+task.title+'”? Past sessions will be kept.')) return;
      if (state.active?.task_id===task.id) reset();
      state.tasks = state.tasks.filter(other => other!==task);
      render();
    };
    list.append(entry);
  }
  if (!list.children.length) list.textContent = completedFilter?'No completed tasks yet.':'No pending tasks.';
  updateTotals();
}

let messageTimeout;
function notify(text, success = false) {
  const box = $('output');
  box.classList.toggle('success', success);
  box.textContent = text;
  box.hidden = false;
  clearTimeout(messageTimeout);
  messageTimeout = setTimeout(() => box.hidden = true, 3500);
}
function save() {
  try {
    const snapshot = JSON.stringify(state);
    if (snapshot === lastSaved) return;
    localStorage.setItem('focusIQ', snapshot);
    lastSaved = snapshot;
  }
  catch { notify('Storage unavailable. Changes apply to this tab only.'); }
}

// A suspended page can return with an old timer after a different window
// paused or completed it. Read the newest snapshot without writing it back.
function restoreSavedState() {
  const snapshot = read('focusIQ');
  if (!snapshot || snapshot === lastSaved) return;
  const latest = JSON.parse(snapshot);
  const rearm = latest.end !== state.end || latest.sound !== state.sound ||
    latest.alarmTone !== state.alarmTone || latest.alarmRepeats !== state.alarmRepeats ||
    latest.alarmVolume !== state.alarmVolume;
  // Another tab can save completion just before this tab's alarm callback.
  const finished = alarm && state.end && !latest.end && state.end <= Date.now();
  const completed = finished && state.active &&
    latest.sessions.find(row => row.session_id === state.active.session_id);
  if (rearm) {
    clearTimeout(deadlineTimer);
    if (!finished) stopAlarm();
  }
  lastSaved = snapshot;
  Object.assign(state,latest);
  updateSoundSettings();
  updateBell();
  appearance();
  render(false);
  if (completed) {
    $('#stopAlarm').hidden = false;
    queueMicrotask(() => reviewSession(completed));
  } else if (finished && state.mode) {
    $('#breakMessage').textContent = modes[state.mode].textContent+' complete!';
    $('#breakAlarm').showModal();
  }
  if (rearm && state.end) armTimer();
}

// Small inline icons keep the app usable offline.
function icon(path, fill = 'none') {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}
$('#full').innerHTML = icon('M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5');
$('#settings').innerHTML = icon('M3 3h18v18H3z M3 17l6-6 5 5 3-3 4 4 M15 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0');
$('#reset').innerHTML = icon('M20 9a9 9 0 1 0 .4 5 M20 4v5h-5');
$('#prev').innerHTML = icon('M15 4l-8 8 8 8');
$('#next').innerHTML = icon('M9 4l8 8-8 8');
$('#subject').insertAdjacentHTML('afterbegin',icon('M2 5q5-2 10 1 5-3 10-1v15q-5-2-10 1-5-3-10-1z M12 6v15'));
$('#subject').insertAdjacentHTML('beforeend',icon('M6 9l6 6 6-6'));
$('#upload').insertAdjacentHTML('afterbegin',icon('M12 16V3m-5 5 5-5 5 5 M3 15v6h18v-6'));
const enterFullscreen = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
$('#full').toggleAttribute('data-unavailable', !enterFullscreen);
$('#notifications').toggleAttribute('data-unavailable', !window.Notification);
$('#full').onclick = async () => {
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else await enterFullscreen.call(document.documentElement);
  } catch { notify('Fullscreen is unavailable in this browser.'); }
};

// The timer has its own audio clock. The ambient mixer can pause independently.
const AudioEngine = window.AudioContext || window.webkitAudioContext;
let audio, alarm, preview, deadlineTimer, alarmRequest;
function canPlayTimerSound() {
  return state.sound && state.alarmVolume > 0;
}
function prepareSound() {
  if (!canPlayTimerSound() || !AudioEngine) return;
  try {
    if (!audio || audio.state === 'closed') {
      audio = new AudioEngine();
      audio.onstatechange = () => {
        if (audio.state !== 'running') return;
        if (state.end && !alarmRequest) scheduleAlarm(state.end);
        else syncAlarm();
      };
    }
    // Call resume directly from the Start/Resume gesture, before any async work.
    audio.resume().catch(() => notify('Allow audio in this browser to hear timer alerts.'));
  } catch {
    notify('Timer sound is unavailable in this browser.');
  }
}

// Original sound recipes. Each note is [start in seconds, frequency, level].
// The partials describe the frequency ratio, strength and decay of each overtone.
const timerSounds = {
  chime: {
    length:1.75,
    notes:[[0,659.25,.18],[.24,987.77,.13],[.52,1318.51,.10]],
    partials:[[1,1,3.1],[2.01,.17,6],[2.76,.10,8],[4.08,.04,13]]
  },
  piano: {
    length:1.85,
    notes:[[0,146.83,.13],[.05,293.66,.15],[.31,369.99,.16],[.58,440,.17],
           [.94,554.37,.14],[1.28,220,.10],[1.28,440,.16]],
    partials:[[1,.78,2.4],[1.002,.22,2.7],[2.001,.43,4],[3.004,.2,6],
              [4.01,.11,9],[5.02,.08,16],[7.04,.05,30]]
  },
  classic: {
    length:.155,
    notes:[[0,880,.21],[.21,1174.66,.21],[.6,880,.21],[.81,1174.66,.21]],
    partials:[[1,1,.65],[3,.27,1],[5,.12,2]]
  }
};

// Synthesize once per sound. Previews and alarms share the same audio samples.
const soundBuffers = new Map();
function soundBuffer(name) {
  if (soundBuffers.has(name)) return soundBuffers.get(name);
  const {notes,partials,length} = timerSounds[name];
  const rate = audio.sampleRate;
  const seconds = notes[notes.length-1][0] + length;
  const buffer = audio.createBuffer(1,Math.ceil(rate*seconds),rate);
  const samples = buffer.getChannelData(0);
  for (const [offset,frequency,level] of notes) {
    const first = Math.floor(offset*rate);
    for (let i=0; i<length*rate; i++) {
      const t = i/rate;
      const phase = 2*Math.PI*frequency*t;
      // Short attack and release avoid clicks at either end of each note.
      const envelope = Math.min(1,t/.005,(length-t)/.025);
      let sample = 0;
      for (const [ratio,strength,decay] of partials) {
        sample += strength*Math.sin(phase*ratio)*Math.exp(-decay*t);
      }
      samples[first+i] += level*envelope*sample;
    }
  }
  soundBuffers.set(name,buffer);
  return buffer;
}

function queueSound(name, count, deadline) {
  const buffer = soundBuffer(name);
  const gain = audio.createGain();
  gain.gain.value = state.alarmVolume/100;
  gain.connect(audio.destination);
  const start = audio.currentTime + Math.max(0,deadline-Date.now())/1000;
  const sources = [];
  // Schedule every repeat on the audio clock before the tab can be throttled.
  for (let i=0; i<count; i++) {
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    source.start(start + i*(buffer.duration+.55));
    sources.push(source);
  }
  return {start,sources,gain};
}

function silence(playback) {
  if (!playback) return;
  for (const source of playback.sources) {
    source.onended = null;
    source.stop();
    source.disconnect();
  }
  playback.gain.disconnect();
}

function stopAlarm() {
  alarmRequest?.release?.();
  alarmRequest = null;
  silence(alarm);
  alarm = null;
  $('#stopAlarm').hidden = true;
  if ($('#breakAlarm').open) $('#breakAlarm').close();
}
$('#stopAlarm').onclick = $('#stopBreakAlarm').onclick = stopAlarm;
$('#rating').onclose = () => {
  reviews?.postMessage($('#rating').dataset.session);
  if (!state.end) stopAlarm();
};
$('#breakAlarm').onclose = () => { if (!state.end) stopAlarm(); };

function scheduleAlarm(deadline) {
  stopPreview();
  stopAlarm();
  if (!canPlayTimerSound() || audio?.state !== 'running') return;
  // Only one window plays the alarm. A waiting tab takes over if it closes.
  const request = alarmRequest = {};
  function claim() {
    if (alarmRequest !== request || state.end !== deadline || Date.now() >= deadline) return;
    queueAlarm(deadline);
    return new Promise(release => request.release = release);
  }
  if (navigator.locks) navigator.locks.request('focusiq-timer',claim);
  else claim();
}

function queueAlarm(deadline) {
  const scheduled = queueSound(state.alarmTone,state.alarmRepeats,deadline);
  alarm = scheduled;
  scheduled.sources.forEach((source,index) => {
    source.onended = () => {
      if (alarm !== scheduled) return;
      if (index === scheduled.sources.length-1) stopAlarm();
      // Wake the UI if the deadline timeout was throttled.
      if (index === 0 && state.end === deadline) tick();
    };
  });
}

function syncAlarm() {
  // An interrupted audio clock can lag behind wall time. Never replay a
  // chime that has already started, even if the page wakes up much later.
  if (!state.end || !alarm || audio.currentTime >= alarm.start) return;
  const secondsLeft = Math.max(0,state.end-Date.now())/1000;
  const drift = alarm.start - audio.currentTime - secondsLeft;
  if (Math.abs(drift) > .25 && (audio.state === 'running' || !secondsLeft)) {
    // Keep ownership when correcting drift, including a late wake-up.
    silence(alarm);
    queueAlarm(state.end);
  }
}

function armTimer() {
  prepareSound();
  scheduleAlarm(state.end);
  clearTimeout(deadlineTimer);
  deadlineTimer = setTimeout(tick, Math.max(0,state.end-Date.now()));
}

// Timer sound preferences are saved immediately, independently of the mixer.
const soundDialog = $('#soundSettings');
const toneRows = all('.soundRow');
const repeatButtons = all('#alarmRepeats button');
function updateSoundSettings() {
  $('#sound').innerHTML = icon('M2 9h5l5-5v16l-5-5H2z '+(canPlayTimerSound() ?
    'M16 8q4 4 0 8 M19 5q7 7 0 14' : 'M16 9l6 6m0-6-6 6'));
  $('#muteAlarm').checked = !state.sound;
  $('#alarmVolume').value = state.alarmVolume;
  $('#alarmPercent').textContent = state.alarmVolume+'%';
  select(repeatButtons,repeatButtons.findIndex(button => +button.value === state.alarmRepeats));
  for (const row of toneRows) {
    const radio = row.querySelector('input');
    const button = row.querySelector('button');
    const active = preview?.name === radio.value;
    radio.checked = state.alarmTone === radio.value;
    button.disabled = !canPlayTimerSound();
    button.innerHTML = active ? icon('M5 5h14v14H5z','currentColor')+'Stop' :
      icon('M6 4l14 8-14 8z','currentColor')+'Preview';
    button.setAttribute('aria-label',(active?'Stop preview of ':'Preview ')+radio.labels[0].textContent);
  }
}
function stopPreview() {
  if (!preview) return;
  silence(preview);
  preview = null;
  updateSoundSettings();
}
function previewTone(name) {
  const sameSound = preview?.name === name;
  stopPreview();
  if (sameSound || !canPlayTimerSound()) return;
  prepareSound();
  if (!audio || audio.state === 'closed' || (alarm && audio.currentTime >= alarm.start)) return;
  preview = queueSound(name,1,0);
  preview.name = name;
  const source = preview.sources[0];
  // A preview must never cover the real timer, even if the page is hidden.
  if (alarm) source.stop(alarm.start);
  source.onended = () => {
    if (preview?.sources[0] === source) stopPreview();
  };
  updateSoundSettings();
}
function changeSound(volumeOnly = false) {
  if (!canPlayTimerSound()) {
    stopPreview();
    stopAlarm();
  } else if (volumeOnly && (alarm || preview)) {
    for (const item of [alarm,preview]) {
      if (item) item.gain.gain.setTargetAtTime(state.alarmVolume/100,audio.currentTime,.015);
    }
  } else {
    stopPreview();
    if (state.end > Date.now() && (!alarm || audio.currentTime < alarm.start)) {
      prepareSound();
      scheduleAlarm(state.end);
    }
  }
  updateSoundSettings();
  save();
}
$('#sound').onclick = () => soundDialog.showModal();
$('#closeSound').onclick = () => soundDialog.close();
soundDialog.onclose = stopPreview;
soundDialog.onclick = event => {
  if (event.target === soundDialog && !soundDialog.matches(':hover')) soundDialog.close();
};
for (const row of toneRows) {
  const radio = row.querySelector('input');
  radio.onchange = () => {
    state.alarmTone = radio.value;
    changeSound();
  };
  row.querySelector('button').onclick = () => previewTone(radio.value);
}
for (const button of repeatButtons) {
  button.onclick = () => {
    state.alarmRepeats = Number(button.value);
    changeSound();
  };
}
$('#alarmVolume').oninput = event => {
  state.alarmVolume = event.target.valueAsNumber;
  changeSound(true);
};
$('#muteAlarm').onchange = event => {
  state.sound = !event.target.checked;
  changeSound();
};
updateSoundSettings();

// Desktop alerts are opt-in. The browser prompt only follows a bell click.
const bell = $('#notifications');
function notificationsEnabled() {
  return state.desktopNotifications && window.Notification?.permission === 'granted';
}
function updateBell() {
  const enabled = notificationsEnabled();
  bell.setAttribute('aria-pressed',enabled);
  bell.title = enabled ? 'Disable desktop notifications' : 'Enable desktop notifications';
  bell.innerHTML = icon('M5 10a7 7 0 0 1 14 0c0 4 2 5 2 7H3c0-2 2-3 2-7 M10 20q2 3 4 0'+
    (enabled ? '' : ' M3 3l18 18'));
}
bell.onclick = async () => {
  if (!window.isSecureContext || !window.Notification) {
    notify('Desktop notifications need a supported browser and HTTPS or localhost.');
    return;
  }
  bell.disabled = true;
  try {
    const enable = !notificationsEnabled();
    let permission = Notification.permission;
    if (permission === 'default') permission = await Notification.requestPermission();
    state.desktopNotifications = enable && permission === 'granted';
    if (permission === 'denied') notify('Allow notifications in your browser’s site settings first.');
    else notify(notificationsEnabled() ? 'Desktop notifications on' : 'Desktop notifications off');
    save();
  } catch {
    notify('Desktop notifications are unavailable in this browser.');
  } finally {
    bell.disabled = false;
    updateBell();
  }
};
async function notifyFocusComplete() {
  if (!notificationsEnabled()) return;
  const options = {
    body:'Focus session completed! Time for a break.',
    tag:'focusiq-'+state.end, silent:true
  };
  try {
    const alert = new Notification('FocusIQ',options);
    alert.onclick = () => { window.focus(); alert.close(); };
  } catch {
    // Mobile browsers may only support notifications from a service worker.
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      await registration.showNotification('FocusIQ',options);
    } catch { notify('Focus complete! Notifications are unavailable here.'); }
  }
}

function select(buttons,index) {
  buttons.forEach((button,i) => {
    button.classList.toggle('active',i === index);
    button.setAttribute('aria-pressed',i === index);
  });
}
function duration() { return state.minutes[state.mode]*60000; }
function reset(mode = state.mode) {
  clearTimeout(deadlineTimer);
  const complete = state.end > 0 && state.end <= Date.now();
  if (complete) {
    // Let the scheduled audio finish unless the user stops or dismisses it.
    stopPreview();
    if (alarm && audio.state !== 'running') prepareSound();
    syncAlarm();
    const message = modes[state.mode].textContent+' complete!';
    if (state.mode === 0) {
      $('#stopAlarm').hidden = !alarm;
      notifyFocusComplete();
    } else if (alarm) {
      $('#breakMessage').textContent = message;
      $('#breakAlarm').showModal();
    } else notify(message);
  } else stopAlarm();
  finishSession(complete);
  state.mode = (mode+3)%3;
  state.end = 0;
  state.remaining = duration();
  render();
}
function switchMode(index) {
  if (index !== state.mode) reset(index);
}
modes.forEach((button,i) => {
  button.onclick = all('#dots button')[i].onclick = () => switchMode(i);
});
$('#prev').onclick = () => switchMode(state.mode-1);
$('#next').onclick = () => switchMode(state.mode+1);
$('#reset').onclick = () => reset();
let touch;
$('#timer').ontouchstart = event => touch = event.touches[0];
$('#timer').ontouchend = event => {
  const end = event.changedTouches[0];
  const dx = end.clientX-touch.clientX;
  if (Math.abs(dx)>55 && Math.abs(dx)>Math.abs(end.clientY-touch.clientY)) {
    if (event.cancelable) event.preventDefault();
    switchMode(state.mode + (dx<0 ? 1 : -1));
  }
};

// Refresh at the next visible second instead of polling an idle timer.
let displayTimer;
function tick() {
  clearTimeout(displayTimer);
  if (state.end) {
    state.remaining = state.end-Date.now();
    if (state.remaining<=0) {
      reset();
      return;
    }
    syncAlarm();
    // The title is still visible on a background browser tab. A hidden
    // standalone window only needs the deadline callback set by armTimer.
    if (!document.hidden || !inStandaloneApp()) {
      displayTimer = setTimeout(tick,(state.remaining-1)%1000+1);
    }
  }
  const seconds = Math.ceil(state.remaining/1000);
  const time = [Math.floor(seconds/60),seconds%60].map(n => String(n).padStart(2,'0')).join(':');
  if ($('#time').textContent !== time) $('#time').textContent = time;
  updatePageTitle();
}
$('#start').onclick = () => {
  if (state.end) {
    tick();
    if (!state.end) return;
    clearTimeout(deadlineTimer);
    stopAlarm();
    closeAway();
    state.end = 0;
  } else {
    if (!state.mode) state.active ??= session(Date.now(),duration()/1000,state.subject);
    state.end = Date.now()+state.remaining;
    armTimer();
  }
  render();
};
document.addEventListener('visibilitychange',visibility);
window.addEventListener('pageshow', event => {
  if (event.persisted) visibility();
});
window.addEventListener('storage',event => {
  if (event.key === 'focusIQ') restoreSavedState();
  if (event.key === 'focusPhoto' && event.newValue) {
    customPhoto(event.newValue);
    appearance();
  }
});
// A restored timer may need another gesture to unlock audio after a reload.
document.addEventListener('click', () => {
  if (state.end && audio?.state === 'suspended') prepareSound();
}, true);

// Shared editor for duration, daily goal and subjects.
function edit(title,current,apply,max) {
  const input = $('#value');
  $('#question').textContent = title;
  input.type = max ? 'number' : 'text';
  input.min = 1;
  input.max = max || '';
  input.maxLength = 36;
  input.setAttribute('list',max ? '' : 'subjects');
  $('#subjects').replaceChildren(...state.subjects.map(name => new Option(name,name)));
  input.value = current;
  $('#editor form').onsubmit = event => {
    event.preventDefault();
    if (!input.value.trim()) return;
    $('#editor').close();
    apply(max ? Number(input.value) : input.value.trim());
    render();
  };
  $('#editor').showModal();
  input.select();
}
$('#time').onclick = () => edit('Duration in minutes',state.minutes[state.mode],value => {
  state.minutes[state.mode] = value;
  reset();
},99);
$('#goal').onclick = () => edit('Daily goal in minutes',state.goal,value => state.goal = value,1440);
$('#subject').onclick = () => edit('Choose or type a subject',state.subject,value => {
  state.subject = value;
  if (state.active) state.active.subject = value;
  if (!state.subjects.includes(value)) state.subjects.push(value);
});

function format(minutes) {
  if (minutes<60) return minutes+' min';
  return Math.floor(minutes/60)+' h'+(minutes%60 ? ' '+minutes%60+' min' : '');
}
function row(name,value) {
  const line = document.createElement('div');
  line.className = 'row';
  for (const text of [name,value]) {
    const span = document.createElement('span');
    span.textContent = text;
    line.append(span);
  }
  $('#stats').append(line);
}
const day = date => new Date(date).toDateString();
let today;
function progress() {
  today = day(Date.now());
  const recorded = Insights.records(state);
  const sessions = recorded.filter(item => item.completion_status === 'completed');
  const total = list => list.reduce((sum,item) => sum+item.minutes,0);
  const studied = total(sessions.filter(item => day(item.date)===today));
  $('#goal span').textContent = format(studied)+' / '+format(state.goal);
  $('#goal progress').max = state.goal;
  $('#goal progress').value = studied;
  const done = state.tasks.filter(task => task.done).length;
  const taskCount = done+' of '+state.tasks.length;
  $('#taskSummary').textContent = taskCount+' completed';
  $('#taskProgress').max = state.tasks.length || 1;
  $('#taskProgress').value = done;
  if (!page) return;
  if (page===3) return showTasks(recorded);
  if (page===1) {
    Insights.render(recorded, state.tasks.length ? taskCount : '');
    return;
  }
  $('#stats').innerHTML = '<h2>'+pages[page].textContent+'</h2>';
  if (!sessions.length) {
    $('#stats').insertAdjacentHTML('beforeend','<p>Completed focus sessions will appear here.</p>');
  } else {
    for (const item of sessions) {
      row(item.subject+' · '+new Date(item.date).toLocaleString([], {dateStyle:'short',timeStyle:'short'}),format(item.minutes));
      if (item.legacy) continue;
      const details = document.createElement('p');
      details.className = 'historyDetails';
      details.textContent = [
        item.task_title, ratings[item.focus_rating-1],
        item.manual_distractions+' manual distractions',
        item.tab_away_count+' tab switches ('+elapsedText(item.time_away_seconds)+' away)',
        item.session_note
      ].filter(Boolean).join(' \u00b7 ');
      $('#stats').append(details);
    }
  }
}
setInterval(() => { if (!document.hidden && day(Date.now())!==today) progress(); },30000);
pages.forEach((button,i) => button.onclick = () => {
  page = i;
  render(false);
  window.scrollTo(0,0);
});
function render(persist = true) {
  select(pages,page);
  select(modes,state.mode);
  select(all('#dots button'),state.mode);
  $('#timer').hidden = page!==0;
  $('#insights').hidden = page!==1;
  $('#stats').hidden = page!==2;
  $('#tasks').hidden = page!==3;
  trackingUI();
  $('#subject span').textContent = state.subject;
  $('#start').innerHTML = state.end ? icon('M6 5h4v14H6z M14 5h4v14h-4z','currentColor')+'Pause' :
    icon('M6 4l14 8-14 8z','currentColor')+(state.remaining===duration() ? 'Start' : 'Resume');
  tick();
  progress();
  if (persist) save();
}

// Background preferences and local image upload.
const sliders = all('#background input[type=range]');
function appearance() {
  select(photos,state.photo);
  $('#scene').style.backgroundImage = photos[state.photo].style.backgroundImage;
  $('#scene').style.filter = `blur(${state.blur}px) brightness(${state.brightness}%)`;
  $('#scene').style.inset = -state.blur*2+'px';
  document.documentElement.style.setProperty('--alpha',1-state.transparency/100);
}
$('#settings').onclick = () => $('#background').showModal();
$('#background').onclick = event => {
  if (event.target === $('#background') && !event.target.matches(':hover')) event.target.close();
};
photos.forEach((button,i) => button.onclick = () => {
  state.photo = i;
  appearance();
  save();
});
for (const slider of sliders) {
  slider.value = state[slider.id];
  slider.oninput = () => {
    state[slider.id] = Number(slider.value);
    appearance();
    save();
  };
}
function customPhoto(url) {
  photos[3].hidden = false;
  photos[3].style.backgroundImage = 'url("'+url+'")';
}
$('#upload').onclick = () => $('#file').click();
$('#file').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    // Resize large photos before saving to limited browser storage.
    const canvas = document.createElement('canvas');
    const limit = matchMedia('(max-width:768px)').matches ? 1440 : 1920;
    const scale = Math.min(1,limit/Math.max(image.width,image.height));
    canvas.width = image.width*scale;
    canvas.height = image.height*scale;
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    const url = canvas.toDataURL('image/jpeg',.84);
    localStorage.setItem('focusPhoto',url);
    customPhoto(url);
    photos[3].click();
  } catch {
    alert('Could not load or store this image. Try a smaller JPEG or PNG.');
  } finally { URL.revokeObjectURL(image.src); }
};
const photo = read('focusPhoto');
if (photo) customPhoto(photo);
else if (state.photo===3) state.photo=0;
appearance();
render();
if (state.end) armTimer();
visibility();

// Ambient sounds have their own audio context, independent of the timer.
const tracks = [
  ['rain','Gentle rain','M6 14a4 4 0 0 1 0-8 6 6 0 0 1 11 2 3 3 0 0 1 1 6H6 M8 17l-2 4m7-4-2 4m7-4-2 4'],
  ['storm','Thunderstorm','M6 14a4 4 0 0 1 0-8 6 6 0 0 1 11 2 3 3 0 0 1 1 6h-2 M12 10l-4 6h6l-4 6'],
  ['fireplace','Fireplace','M12 22C1 20 4 10 7 8l2 4q4-5 2-10c10 7 13 18 1 20Z M12 22q-5-2 1-8 4 6-1 8'],
  ['birds','Forest birds','M2 19Q8 15 11 7a5 5 0 0 1 9 2l2 2-4 1Q15 22 2 19Z M16 8h.1 M7 16l5-3'],
  ['waves','Ocean waves','M2 6q3-3 7 0t7 0 6 0 M2 12q3-3 7 0t7 0 6 0 M2 18q3-3 7 0t7 0 6 0'],
  ['coffee-shop','Cozy coffee shop','M3 9h14v6q0 6-7 6t-7-6Z M17 10h2a3 3 0 0 1 0 6h-2 M7 6V3m5 3V3']
];
const mix = JSON.parse(read('focusMix')) || {
  rain:55, storm:0, fireplace:0, birds:0, waves:0, 'coffee-shop':0, master:50
};
const mixer = $('#mixer');
const playMix = $('#playMix');
const channels = {};
let playing = false;
let context, masterGain, pauseTimeout;
const useNativeAudio = location.protocol === 'file:' || !AudioEngine;

$('#headphones').innerHTML = icon('M3 14v-2a9 9 0 0 1 18 0v2 M3 13h4v8H5q-2 0-2-2Z M21 13h-4v8h2q2 0 2-2Z');
$('#headphones').onclick = () => mixer.showModal();
$('#closeMix').onclick = () => mixer.close();
mixer.onclick = event => {
  if (event.target === mixer && !mixer.matches(':hover')) mixer.close();
};

// On a web server, buffer loops run on the audio clock even in background tabs.
function fade(node, value, seconds) {
  node.gain.setTargetAtTime(value,context.currentTime,seconds/5);
}
async function loadTrack(id,name) {
  const url = 'assets/audio/'+id+'.mp3';
  const channel = channels[id] = {};
  try {
    // Browsers block fetch() on file URLs. Native audio still supports local files.
    if (useNativeAudio) {
      const player = channel.player = new Audio(url);
      player.loop = true;
      player.volume = 0;
      await player.play();
      updateMix();
      return;
    }
    const response = await fetch(url);
    if (!response.ok) throw Error(response.status);
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    const source = channel.source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    channel.gain = context.createGain();
    channel.gain.gain.value = 0;
    source.connect(channel.gain).connect(masterGain);
    source.start();
    fade(channel.gain,mix[id]/100,.7);
    if (!mix[id]) releaseSilentTrack(id,channel);
  } catch {
    delete channels[id];
    $('#mixStatus').textContent = 'Could not play '+name+'. Pause and play to retry.';
  }
}

// A decoded loop can use tens of MB. Release it after the volume fades
// to zero, unless the user moves the slider back up.
function releaseSilentTrack(id,channel) {
  if (channel.release) return;
  channel.release = setTimeout(() => {
    channel.release = null;
    if (mix[id] || channels[id] !== channel) return;
    channel.source.stop();
    channel.source.disconnect();
    channel.gain.disconnect();
    delete channels[id];
  },1500);
}

// Ease native player volume when opening index.html directly.
function localFade(player,target) {
  clearInterval(player.fader);
  if (target && player.paused) player.play().catch(() => {
    $('#mixStatus').textContent = 'Playback unavailable. Try opening FocusIQ over HTTP.';
  });
  const start = performance.now();
  const from = player.volume;
  player.fader = setInterval(() => {
    const fraction = Math.min(1,(performance.now()-start)/450);
    player.volume = from*(1-fraction)+target*fraction;
    if (fraction===1) {
      clearInterval(player.fader);
      if (!target) player.pause();
    }
  },20);
}

function updateMix() {
  const level = playing ? mix.master/100 : 0;
  if (masterGain) fade(masterGain,level,.55);
  for (const [id,name] of tracks) {
    const channel = channels[id];
    if (!channel && playing && mix[id]) loadTrack(id,name);
    if (channel?.gain) {
      fade(channel.gain,mix[id]/100,.35);
      if (!mix[id]) releaseSilentTrack(id,channel);
    }
    if (channel?.player) localFade(channel.player,level*mix[id]/100);
  }
  $('#headphones').classList.toggle('playing',playing);
  playMix.textContent = playing ? 'Pause all' : 'Play all';
  playMix.disabled = !playing && !tracks.some(([id]) => mix[id]);
  $('#mixStatus').textContent = playMix.disabled ? 'Raise a sound to start your mix.' : '';
}

playMix.onclick = () => {
  clearTimeout(pauseTimeout);
  playing = !playing;
  if (!useNativeAudio) {
    if (!context) {
      // The bundled recordings are 32 kHz. Avoid upsampling every mobile loop.
      try { context = new AudioEngine({sampleRate:32000}); }
      catch { context = new AudioEngine(); }
      masterGain = context.createGain();
      masterGain.gain.value = 0;
      masterGain.connect(context.destination);
    }
    if (playing) context.resume();
    else pauseTimeout = setTimeout(() => context.suspend(),750);
  }
  updateMix();
};

function addSlider([id,name,path]) {
  const label = document.createElement('label');
  label.innerHTML = icon(path)+name+'<span aria-hidden="true"></span><input type="range" min="0" max="100">';
  const slider = label.querySelector('input');
  slider.value = mix[id];
  const percent = label.querySelector('span');
  percent.textContent = mix[id]+'%';
  slider.oninput = () => {
    mix[id] = slider.valueAsNumber;
    percent.textContent = mix[id]+'%';
    updateMix();
    try { localStorage.setItem('focusMix',JSON.stringify(mix)); }
    catch { $('#mixStatus').textContent = 'Volume settings apply to this tab only.'; }
  };
  $(id==='master' ? '#master' : '#tracks').append(label);
}
tracks.forEach(addSlider);
addSlider(['master','Master volume','M2 9h5l5-5v16l-5-5H2z M16 8q4 4 0 8 M19 5q7 7 0 14']);
updateMix();
