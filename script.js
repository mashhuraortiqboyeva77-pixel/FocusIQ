const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const modes = all('#modes button');
const pages = all('nav button');
const photos = all('#photos button');

// Keep the uploaded image separate so timer updates stay small.
function read(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
const state = JSON.parse(read('focusIQ')) || {
  minutes:[25,5,15], mode:0, remaining:1500000, end:0,
  subject:'SQL practice', subjects:['SQL practice','Mathematics','Reading','Writing'],
  sessions:[], goal:120, sound:true, photo:0, blur:0, brightness:100, transparency:77
};
let page = 0;
let messageTimeout;
function notify(text) {
  const box = $('output');
  box.textContent = text;
  box.hidden = false;
  clearTimeout(messageTimeout);
  messageTimeout = setTimeout(() => box.hidden = true, 3500);
}
function save() {
  try { localStorage.setItem('focusIQ', JSON.stringify(state)); }
  catch { notify('Storage unavailable. Changes apply to this tab only.'); }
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
$('#full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { notify('Fullscreen is unavailable in this browser.'); }
};

let audio;
function prepareSound() {
  if (!state.sound || !window.AudioContext) return;
  audio ??= new AudioContext();
  audio.resume();
}
function chime() {
  if (!audio || !state.sound) return;
  [523,659,784].forEach((frequency,i) => {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const at = audio.currentTime + i*.16;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(.12,at);
    volume.gain.exponentialRampToValueAtTime(.001,at+1);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at+1);
  });
}
$('#sound').onclick = () => {
  state.sound = !state.sound;
  render();
  prepareSound();
  chime();
};

function select(buttons,index) {
  buttons.forEach((button,i) => {
    button.classList.toggle('active',i === index);
    button.setAttribute('aria-pressed',i === index);
  });
}
function duration() { return state.minutes[state.mode]*60000; }
function reset(mode = state.mode) {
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

// The interval only refreshes the display. The deadline determines elapsed time.
function tick() {
  if (state.end) {
    state.remaining = state.end-Date.now();
    if (state.remaining<=0) {
      if (state.mode===0) {
        state.sessions.unshift({date:state.end, subject:state.subject, minutes:state.minutes[0]});
      }
      notify(modes[state.mode].textContent+' complete!');
      reset();
      chime();
      return;
    }
  }
  const seconds = Math.ceil(state.remaining/1000);
  const time = [Math.floor(seconds/60),seconds%60].map(n => String(n).padStart(2,'0')).join(':');
  $('#time').textContent = time;
  document.title = time+' · FocusIQ';
}
$('#start').onclick = () => {
  prepareSound();
  if (state.end) {
    tick();
    state.end = 0;
  } else state.end = Date.now()+state.remaining;
  render();
};
document.addEventListener('visibilitychange',tick);
setInterval(tick,250);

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
  $('form').onsubmit = event => {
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
  const sessions = state.sessions;
  const total = list => list.reduce((sum,item) => sum+item.minutes,0);
  const studied = total(sessions.filter(item => day(item.date)===today));
  $('#goal span').textContent = format(studied)+' / '+format(state.goal);
  $('progress').max = state.goal;
  $('progress').value = studied;
  if (!page) return;
  $('#stats').innerHTML = '<h2>'+pages[page].textContent+'</h2>';
  if (page===1) {
    row('Today',format(studied));
    row('All time',format(total(sessions)));
    row('Focus sessions',sessions.length);
    for (const subject of state.subjects) {
      const minutes = total(sessions.filter(item => item.subject===subject));
      if (minutes) row(subject,format(minutes));
    }
  } else if (!sessions.length) {
    $('#stats').insertAdjacentHTML('beforeend','<p>Completed focus sessions will appear here.</p>');
  } else {
    for (const item of sessions) {
      row(item.subject+' · '+new Date(item.date).toLocaleString([], {dateStyle:'short',timeStyle:'short'}),format(item.minutes));
    }
  }
}
setInterval(() => { if (day(Date.now())!==today) progress(); },1000);
pages.forEach((button,i) => button.onclick = () => { page=i; render(); });
function render() {
  select(pages,page);
  select(modes,state.mode);
  select(all('#dots button'),state.mode);
  $('#timer').hidden = page!==0;
  $('#stats').hidden = !page;
  $('#subject span').textContent = state.subject;
  $('#sound').setAttribute('aria-pressed',state.sound);
  $('#sound').innerHTML = icon('M2 9h5l5-5v16l-5-5H2z '+(state.sound ?
    'M16 8q4 4 0 8 M19 5q7 7 0 14' : 'M16 9l6 6m0-6-6 6'));
  $('#start').innerHTML = state.end ? icon('M6 5h4v14H6z M14 5h4v14h-4z','currentColor')+'Pause' :
    icon('M6 4l14 8-14 8z','currentColor')+(state.remaining===duration() ? 'Start' : 'Resume');
  tick();
  progress();
  save();
}

// Background preferences and local image upload.
const sliders = all('input[type=range]');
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
    const scale = Math.min(1,1920/Math.max(image.width,image.height));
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
