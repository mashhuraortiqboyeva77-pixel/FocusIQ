// Reporting is read-only. Calendar keys are days on the local calendar, even
// across 23- and 25-hour days. Session durations are always measured in seconds.
const Insights = (() => {
  const dayMs = 86400000;
  const get = id => document.getElementById(id);
  const period = get('insightPeriod');
  const subject = get('insightSubject');
  const exportMenu = get('insightExport');
  const tooltip = get('chartTooltip');
  const colors = ['#9de9d2','#cabaff','#ffc6a9','#a4d5ff','#f4b4d7','#f2dc99'];
  let history = [];
  let selected = [];
  let reportData;

  function timestamp(value) {
    if (value == null || value === '') return null;
    // Older versions used the date field. Parse a date without a time locally.
    if (typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)) value += 'T00:00:00';
    // Accept Unix seconds as well as the app's millisecond timestamps.
    const numeric = Number(value);
    const date = new Date(Number.isFinite(numeric) ? (/^\d{10}$/.test(value) ? numeric*1000 : numeric) : value);
    return Number.isFinite(date.getTime()) ? date.getTime() : null;
  }

  function localDay(ms) {
    const d = new Date(ms);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / dayMs;
  }

  const calendarLabel = options => new Intl.DateTimeFormat('en-US',{...options,timeZone:'UTC'});
  const dateLabel = calendarLabel({month:'short',day:'numeric',year:'numeric'});
  const shortLabel = calendarLabel({month:'short',day:'numeric'});
  const weekday = calendarLabel({weekday:'short'});
  const monthLabel = calendarLabel({month:'short'});

  function records(state) {
    const rows = [];
    const ids = new Set();
    const fingerprints = new Map();
    for (const [items, fallback] of [[state.sessions,'completed'],[state.interrupted,'interrupted']]) {
      for (const raw of items || []) {
        if (!raw || typeof raw !== 'object') continue;
        const mode = String(raw.mode ?? raw.type ?? 'focus').toLowerCase();
        if (!['focus','0','study'].includes(mode) || raw.isBreak || /break/i.test(raw.type)) continue;
        const status = raw.completion_status ?? fallback;
        if (status !== 'completed' && status !== 'interrupted') continue;
        const start = timestamp(raw.start_time);
        const end = timestamp(raw.end_time) ?? timestamp(raw.date) ?? start;
        const seconds = Number(raw.actual_duration ?? raw.minutes*60);
        if (end === null || !Number.isFinite(seconds) || seconds <= 0) continue;

        const id = String(raw.session_id ?? raw.id ?? '');
        const name = String(raw.subject || 'Unassigned');
        const key = JSON.stringify([end,seconds,name]);
        if (id && ids.has(id)) continue;
        // Old records have no ID. Prefer the richer record if it also appears
        // in the original date/minutes format, regardless of input order.
        const match = fingerprints.get(key);
        const identified = Boolean(id && !raw.legacy);
        if (match && !identified) continue;
        if (id) ids.add(id);
        const index = match && !match.identified ? match.index : rows.length;
        fingerprints.set(key,{index,identified});

        const rating = Number(raw.focus_rating);
        rows[index] = {
          ...raw,
          date:end, minutes:seconds/60, subject:name,
          actual_duration:seconds, completion_status:status,
          focus_rating:Number.isInteger(rating) && rating>=1 && rating<=5 ? rating : null,
          legacy:raw.legacy ?? (!raw.session_id && raw.actual_duration == null),
          dayKey:localDay(end),
          hour:start === null || raw.legacy ? null : new Date(start).getHours(),
          original:raw
        };
      }
    }
    return rows;
  }

  function duration(seconds) {
    const total = Math.round(seconds);
    if (total < 60) return total ? total+'s' : seconds>0 ? '<1s' : '0 min';
    const minutes = Math.floor(total/60);
    return [minutes>=60 ? Math.floor(minutes/60)+'h' : '', minutes%60 ? minutes%60+'m' : '',
      total%60 ? total%60+'s' : ''].filter(Boolean).join(' ');
  }

  const sum = rows => rows.reduce((s,r) => s+r.actual_duration,0);
  const rated = rows => rows.filter(r => r.focus_rating != null);
  const average = rows => rows.reduce((s,r) => s+r.focus_rating,0)/rows.length;
  const hourLabel = hour => String(hour).padStart(2,'0')+':00';
  const swatch = i => colors[i] || 'hsl('+((i*137)%360)+' 75% 79%)';

  function group(rows, field) {
    const groups = new Map();
    for (const row of rows) {
      const key = row[field];
      if (key == null) continue;
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(row);
    }
    return groups;
  }

  function streak(rows, today) {
    const days = new Set(rows.map(r => r.dayKey));
    let end = days.has(today) ? today : today-1;
    let length = 0;
    while (days.has(end-length)) length++;
    return length;
  }

  // Construct all data labels as text, including user-entered subjects.
  function element(tag, parent, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    parent.append(node);
    return node;
  }

  function chart(id, caption, emptyMessage) {
    const container = get(id);
    container.replaceChildren();
    element('p',container,'insightCaption',caption);
    if (emptyMessage) element('div',container,'insightEmpty',emptyMessage);
    return container;
  }

  function overviewMetrics(rows, currentStreak) {
    const finished = rows.filter(r => r.completion_status==='completed').length;
    const scores = rated(rows);
    return [
      ['Total study time',duration(sum(rows)),0,'M12 3a9 9 0 1 0 .01 0 M12 7v5l3 2'],
      ['Completed sessions',finished,3,'M21 12a9 9 0 1 1-4-7 M8 11l4 4 9-10'],
      ['Current streak',currentStreak+(currentStreak===1?' day':' days'),2,'M12 22C1 20 4 10 7 8l2 4q4-5 2-10c10 7 13 18 1 20Z M12 22q-5-2 1-8 4 6-1 8'],
      ['Average focus',scores.length ? average(scores).toFixed(1)+' / 5' : '—',1,'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9Z']
    ];
  }

  function overview(rows, currentStreak) {
    const metrics = overviewMetrics(rows,currentStreak);
    const parent = get('insightOverview');
    parent.replaceChildren();
    for (const [name,value,color,path] of metrics) {
      const card = element('article',parent,'glass');
      const badge = element('span',card,'metricIcon');
      badge.style.color = colors[color];
      badge.innerHTML = icon(path);
      element('span',card,'metricLabel',name);
      element('b',card,'metricValue',value);
    }
    parent.children[2].tabIndex = parent.children[3].tabIndex = 0;
    tip(parent.children[2],'Current streak · '+metrics[2][1]+'. Counts all dates for this subject, ending today or yesterday.');
    tip(parent.children[3],'Average focus · '+metrics[3][1]+' from '+rated(rows).length+' rated sessions.');
  }

  function tip(node, text) {
    node.dataset.tip = text;
    node.setAttribute('aria-label',text);
    node.setAttribute('aria-describedby','chartTooltip');
  }

  function showTip(node) {
    tooltip.textContent = node.dataset.tip;
    tooltip.hidden = false;
    const bounds = node.getBoundingClientRect();
    const left = bounds.left + (bounds.width-tooltip.offsetWidth)/2;
    const above = bounds.top-tooltip.offsetHeight-9;
    tooltip.style.left = Math.max(8,Math.min(left,innerWidth-tooltip.offsetWidth-8))+'px';
    tooltip.style.top = (above>6 ? above : bounds.bottom+8)+'px';
  }
  const hideTip = () => tooltip.hidden = true;
  const panel = get('insights');
  for (const event of ['pointerover','focusin','click']) {
    panel.addEventListener(event, e => {
      const node = e.target.closest('[data-tip]');
      if (node) showTip(node);
      else hideTip();
    });
  }
  panel.addEventListener('pointerout',e => {
    if (e.pointerType !== 'touch' && !e.target.closest('[data-tip]')?.contains(e.relatedTarget)) hideTip();
  });
  panel.addEventListener('focusout',hideTip);
  document.addEventListener('scroll',hideTip,true);
  window.addEventListener('resize',hideTip);
  document.addEventListener('pointerdown', e => {
    if (!exportMenu.contains(e.target)) exportMenu.open = false;
    if (!panel.contains(e.target)) hideTip();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      hideTip();
      if (exportMenu.open) {
        exportMenu.open = false;
        exportMenu.querySelector('summary').focus();
      }
    }
  });

  // One tab stop per chart. Arrow keys move through the individual values.
  function keyboardChart(container) {
    const points = [...container.querySelectorAll('button[data-tip]')];
    points.forEach((point,index) => point.tabIndex = index ? -1 : 0);
    container.onkeydown = event => {
      const position = points.indexOf(event.target);
      const step = {ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[event.key];
      if (position<0 || !step) return;
      event.preventDefault();
      const next = points[(position+step+points.length)%points.length];
      event.target.tabIndex = -1;
      next.tabIndex = 0;
      next.focus({preventScroll:true});
      next.scrollIntoView({block:'nearest',inline:'nearest'});
      showTip(next);
    };
  }

  // Both axes keep their labels at a readable size as the plot narrows.
  function timeline(container, points, kind) {
    const line = kind==='line';
    const hourly = kind==='hours';
    const high = points.reduce((m,p) => Math.max(m,p.value),0);
    const step = [15,30,60,120,300,600,900,1800,3600,7200,10800,21600].find(n => n*4>=high)
      || Math.ceil(high/14400)*3600;
    const min = line ? 1 : 0;
    const max = line ? 5 : step*4;
    const root = element('div',container,'timeline '+kind);
    const labels = element('div',root,'plotAxis');
    for (let i=0; i<=4; i++) {
      const n = max-(max-min)*i/4;
      element('span',labels,'',line ? n : n ? duration(n) : '0');
    }
    const viewport = element('div',root,'plotScroll');
    const plot = element('div',viewport,'plot');
    plot.style.minWidth = points.length*(hourly ? 10 : 14)+'px';
    const stride = points.length<=7 ? 1 : Math.min(5,Math.ceil(points.length/6));
    const coords = [];
    points.forEach((point,i) => {
      const x = (i+.5)*100/points.length;
      const y = (point.value-min)*100/(max-min);
      if (point.value!=null) {
        const button = element('button',plot,'plotPoint');
        button.style.left = x+'%';
        button.style.width = 100/points.length+'%';
        const mark = element('span',button,line?'plotDot':'plotBar');
        mark.style[line?'bottom':'height'] = y+'%';
        if (line) coords.push([x,100-y]);
        tip(button,point.tip);
      }
      if (i%stride===0) {
        const label = element('span',plot,'plotLabel',point.label);
        const inset = hourly || points.length>7 ? Math.min(7,180/points.length) : 0;
        label.style.left = Math.max(inset,Math.min(x,100-inset))+'%';
      }
    });
    if (line && coords.length>1) {
      // Only rated days have points. No missing rating is plotted as zero.
      const path = coords.map(pair=>pair.join(',')).join(' ');
      plot.insertAdjacentHTML('afterbegin',`<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="focusFill" x1="0" x2="0" y1="0" y2="1">
          <stop stop-color="#cabaff" stop-opacity=".35"/><stop offset="1" stop-color="#cabaff" stop-opacity="0"/>
        </linearGradient></defs>
        <polygon points="${coords[0][0]},100 ${path} ${coords[coords.length-1][0]},100" fill="url(#focusFill)"/>
        <polyline points="${path}" fill="none" stroke="#d4c3ff" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
      </svg>`);
    }
    viewport.scrollLeft = viewport.scrollWidth;
    keyboardChart(root);
  }

  function dailyCharts(days, rows) {
    const daily = chart('dailyStudy','Focus time by day',!rows.length && 'No study time in this range.');
    const trend = chart('focusTrend','Daily average · 1 to 5',!rated(rows).length && 'Rate a focus session to start your trend.');
    if (!rows.length) return;
    timeline(daily,days.map(d => ({
      value:d.time, label:d.label, tip:d.date+' · '+duration(d.time)
    })),'daily');
    if (rated(rows).length) {
      timeline(trend,days.map(d => ({
        value:d.rating, label:d.label, tip:d.date+' · '+d.rating?.toFixed(2)+' / 5 · '+d.count+' rated'
      })),'line');
    }
  }

  function hourlyChart(hours) {
    const box = chart('hourlyStudy','Study time by local start hour',!hours.size && 'No recorded start times in this range.');
    if (!hours.size) return;
    const points = Array.from({length:24},(_,i) => {
      const value = sum(hours.get(i) || []);
      return {value,label:hourLabel(i),tip:hourLabel(i)+'–'+hourLabel(i+1)+' · '+duration(value)};
    });
    timeline(box,points,'hours');
  }

  function donut(subjects,total) {
    const box = chart('subjectStudy','Share of study time',!total && 'No subjects with study time in this range.');
    if (!total) return;
    const body = element('div',box,'subjectBody');
    const ring = element('div',body,'subjectRing');
    const list = element('div',body,'subjectList');
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 100 100');
    svg.setAttribute('aria-hidden','true');
    ring.append(svg);
    element('b',ring,'',duration(total));
    let offset = 0;
    subjects.forEach(([name,time],i) => {
      const share = time/total*100;
      const percent = share<.1 ? '<0.1%' : +share.toFixed(1)+'%';
      const text = name+' · '+duration(time)+' · '+percent;
      const arc = document.createElementNS(svg.namespaceURI,'circle');
      const gap = subjects.length>1 ? Math.min(.9,share*.12) : 0;
      const attrs = {cx:50,cy:50,r:41,pathLength:100,fill:'none',stroke:swatch(i),
        'stroke-width':15,'stroke-dasharray':(share-gap)+' 100','stroke-dashoffset':-offset};
      for (const [key,value] of Object.entries(attrs)) arc.setAttribute(key,value);
      svg.append(arc);
      arc.dataset.tip = text;
      offset += share;
      const entry = element('button',list,'subjectKey');
      element('span',entry,'subjectChip').style.background = swatch(i);
      element('span',entry,'',name);
      element('b',entry,'',percent);
      tip(entry,text);
      for (const event of ['pointerenter','focus']) entry.addEventListener(event,()=>arc.classList.add('lit'));
      for (const event of ['pointerleave','blur']) entry.addEventListener(event,()=>arc.classList.remove('lit'));
    });
    keyboardChart(list);
  }

  // The old timer had no distraction counter. Its default zeros are unknown.
  function tracked(rows,field) {
    return rows.filter(r => !r.legacy && Number.isFinite(r[field]) && r[field]>=0);
  }
  function distractionMetrics(rows) {
    const metrics = [
      ['Manual distractions','manual_distractions',colors[2]],
      ['Tab switches','tab_away_count',colors[3]]
    ].map(([label,field,color]) => {
      const known = tracked(rows,field);
      return {label,color,count:known.length,total:known.reduce((n,r)=>n+r[field],0)};
    });
    const away = tracked(rows,'time_away_seconds');
    return {metrics,awayTime:away.length ? duration(away.reduce((n,r)=>n+r.time_away_seconds,0)) : null};
  }

  function distractions(rows) {
    const {metrics,awayTime} = distractionMetrics(rows);
    const box = chart('distractionStudy','Tab switches may be study related.',
      !metrics.some(m=>m.count) && 'No distraction data in this range.');
    if (!metrics.some(m=>m.count)) return;
    const max = Math.max(1,...metrics.map(m=>m.total));
    for (const m of metrics) {
      const bar = element('button',box,'compareRow');
      element('span',bar,'',m.label);
      element('b',bar,'',m.count ? m.total : '—');
      const track = element('span',bar,'compareTrack');
      const fill = element('span',track,'');
      fill.style.width = m.total/max*100+'%';
      fill.style.backgroundColor = m.color;
      tip(bar,m.label+' · '+(m.count ? m.total+' across '+m.count+' sessions' : 'Not recorded'));
    }
    if (awayTime) element('div',box,'awayTime','Time away · '+awayTime);
  }

  function heatmap(days) {
    const active = days.filter(d=>d.time>0);
    const first = days[0].key;
    const last = days[days.length-1].key;
    const label = new Date(first*dayMs).getUTCFullYear()===new Date(last*dayMs).getUTCFullYear() ? shortLabel : dateLabel;
    const range = label.formatRange(new Date(first*dayMs),new Date(last*dayMs));
    const box = chart('activityStudy',active.length+' active '+(active.length===1?'day':'days')+' · '+range,
      !active.length && 'Your study days will appear here.');
    if (!active.length) return;
    const max = active.reduce((m,d)=>Math.max(m,d.time),0);
    const body = element('div',box,'heatBody');
    const labels = element('div',body,'heatLabels');
    for (const name of ['Mon','','Wed','','Fri','','Sun']) element('span',labels,'',name);
    const scroll = element('div',body,'heatScroll');
    const grid = element('div',scroll,'heatGrid');
    const monday = first-(new Date(first*dayMs).getUTCDay()+6)%7;
    const span = Math.ceil((last-monday+1)/7);
    const weeks = Math.max(18,span);
    const firstMonday = monday - (weeks-span)*7;
    for (let key=firstMonday; key<firstMonday+weeks*7; key++) {
      // Start a month label on its first Monday, aligned with the week column.
      if ((key-firstMonday)%7===0) {
        const month = new Date(key*dayMs);
        const show = month.getUTCDate()<=7 && key+7<last;
        element('span',grid,'heatMonth',show ? monthLabel.format(month) : '');
      }
      const d = days[key-first];
      if (!d) {
        element('span',grid,'outOfRange');
        continue;
      }
      const cell = element('button',grid,'heatCell');
      cell.dataset.level = Math.ceil(4*d.time/max);
      tip(cell,d.date+' · '+duration(d.time));
    }
    scroll.scrollLeft = scroll.scrollWidth;
    const key = element('div',box,'heatLegend');
    element('span',key,'','Less');
    for (let level=0; level<=4; level++) element('span',key,'heatCell').dataset.level = level;
    element('span',key,'','More');
    keyboardChart(grid);
  }

  // Compare only groups with enough observations to support the statement.
  function observations(rows, allDates, today, subjects, hours) {
    const results = [];
    function note(title,message) {
      results.push({title,message});
    }

    const ranked = [];
    for (const [hour,items] of hours) {
      const scores = rated(items);
      if (scores.length>=3) ranked.push({hour,score:average(scores),count:scores.length});
    }
    ranked.sort((a,b)=>b.score-a.score);
    if (ranked.length>=2 && ranked[0].score>ranked[1].score) {
      const top = ranked[0];
      note('Highest-rated hour','Sessions starting at '+hourLabel(top.hour)+' averaged '+top.score.toFixed(1)+
        '/5 across '+top.count+' ratings. Only hours with at least three ratings were compared.');
    }

    if (subjects.length>1 && rows.length>=3 && subjects[0][1]>subjects[1][1]) {
      const [name,time] = subjects[0];
      note('Most studied subject',name+' accounted for '+duration(time)+', or '+Math.round(100*time/sum(rows))+'% of your study time.');
    }

    // The prior week is the comparison baseline, with the same subject filter.
    if (period.value!=='1') {
      const recent = allDates.filter(r=>r.dayKey>=today-6);
      const previous = allDates.filter(r=>r.dayKey>=today-13 && r.dayKey<today-6);
      if ([recent,previous].every(week=>week.length>=3 && group(week,'dayKey').size>=2)) {
        const change = Math.round((sum(recent)/sum(previous)-1)*100);
        note('Weekly comparison','You studied '+duration(sum(recent))+' in the last 7 days, '+
          (change ? Math.abs(change)+'% '+(change>0?'more':'less')+' than' : 'about the same as')+
          ' the previous 7 days ('+duration(sum(previous))+').');
      }
    }

    const scores = rated(rows);
    if (scores.length>=6 && scores[0].dayKey!==scores[5].dayKey) {
      const newScore = average(scores.slice(0,3));
      const oldScore = average(scores.slice(3,6));
      note('Focus trend','Your last three ratings averaged '+newScore.toFixed(1)+'/5, compared with '+oldScore.toFixed(1)+'/5 for the previous three.');
    }

    const manual = tracked(rows,'manual_distractions');
    if (manual.length>=5) {
      const affected = manual.filter(r=>r.manual_distractions>0).length;
      note('Distraction patterns','You logged manual distractions in '+affected+' of '+manual.length+' tracked sessions. Tab switches are counted separately.');
    }
    return results;
  }

  function insights(rows, allDates, today, subjects, hours) {
    const notes = get('insightNotes');
    notes.replaceChildren();
    for (const {title,message} of observations(rows,allDates,today,subjects,hours)) {
      const block = element('div',notes,'observation');
      element('b',block,'',title);
      element('p',block,'',message);
    }
    if (!notes.children.length) {
      element('p',notes,'insightCaption','More sessions across different days, subjects or hours will reveal patterns here.');
    }
  }

  function draw() {
    hideTip();
    exportMenu.open = false;
    const today = localDay(Date.now());
    const allDates = history.filter(r=>r.dayKey<=today && (!subject.value || r.subject===subject.value));
    const count = Number(period.value);
    const first = count ? today-count+1 : allDates[allDates.length-1]?.dayKey ?? today;
    selected = allDates.filter(r=>r.dayKey>=first);
    const groups = group(selected,'dayKey');
    const subjects = [...group(selected,'subject')].map(([key,rows])=>[key,sum(rows)]).sort((a,b)=>b[1]-a[1]);
    const hours = group(selected,'hour');
    const days = [];
    for (let key=first; key<=today; key++) {
      const rows = groups.get(key) || [];
      const scores = rated(rows);
      days.push({
        key, time:sum(rows), count:scores.length, rating:scores.length ? average(scores) : null,
        date:dateLabel.format(key*dayMs),
        label:(today-first<7 ? weekday : shortLabel).format(key*dayMs)
      });
    }
    overview(selected,streak(allDates,today));
    dailyCharts(days,selected);
    donut(subjects,sum(selected));
    distractions(selected);
    hourlyChart(hours);
    heatmap(days);
    insights(selected,allDates,today,subjects,hours);
    reportData = {days,subjects,hours,today};
  }

  function render(rows, taskCount) {
    history = rows.sort((a,b)=>b.date-a.date);
    const previous = subject.value;
    const names = [...new Set(rows.map(r=>r.subject))].sort((a,b)=>a.localeCompare(b));
    subject.replaceChildren(new Option('All subjects',''),...names.map(name=>new Option(name,name)));
    if (names.includes(previous)) subject.value = previous;
    get('insightTasks').textContent = taskCount ? 'Tasks completed · '+taskCount+' overall' : '';
    draw();
  }
  period.onchange = subject.onchange = draw;

  // Preserve all source columns and provide a consistent schema for older rows.
  const columns = ['session_id','task_id','task_title','subject','start_time','end_time',
    'planned_duration','actual_duration','focus_rating','manual_distractions','tab_away_count',
    'time_away_seconds','completion_status','session_note','local_date'];

  function exportRow(row) {
    const raw = row.original;
    const entry = Object.fromEntries(columns.map(key=>[key,null]));
    return {
      ...entry, ...raw,
      end_time:raw.end_time ?? raw.date ?? null,
      actual_duration:row.actual_duration,
      completion_status:row.completion_status,
      local_date:new Date(row.dayKey*dayMs).toISOString().slice(0,10)
    };
  }

  function csvField(value) {55
    if (value==null) return '';
    let text = typeof value==='object' ? JSON.stringify(value) : String(value);
    // Keep user-entered notes and subjects from running as spreadsheet formulas.
    if (typeof value==='string' && /^\s*[=+@-]/.test(text)) text = "'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  }

  // Capture the active filters before the PDF library loads. Unlike the dashboard's
  // historical comparisons, the report uses only sessions in the chosen period.
  function reportSnapshot() {
    const {days,subjects,hours,today} = reportData;
    return {
      period:period.selectedOptions[0].textContent,
      subject:subject.value || 'All subjects',
      generated:dateLabel.format(localDay(Date.now())*dayMs),
      days, subjects, colors, duration, total:sum(selected),
      metrics:overviewMetrics(selected,streak(selected,today)),
      distractions:distractionMetrics(selected),
      hourly:Array.from({length:24},(_,i)=>sum(hours.get(i) || [])),
      notes:observations(selected,selected,today,subjects,hours)
    };
  }

  function download(type) {
    const stamp = new Date(localDay(Date.now())*dayMs).toISOString().slice(0,10);
    if (type==='pdf') {
      const button = exportMenu.querySelector('[data-export="pdf"]');
      button.disabled = true;
      exportMenu.open = false;
      exportMenu.querySelector('summary').focus();
      FocusPDF.download(reportSnapshot(),'FocusIQ_Report_'+stamp+'.pdf')
        .catch(error => {
          console.error('PDF export failed',error);
          notify('Could not create the PDF. Please try again.');
        })
        .finally(()=>button.disabled=false);
      return;
    }
    const rows = selected.map(exportRow);
    let data;
    if (type==='csv') {
      const keys = new Set(columns);
      for (const row of rows) for (const key of Object.keys(row)) keys.add(key);
      const fields = [...keys];
      const lines = [fields.map(csvField).join(',')];
      for (const row of rows) lines.push(fields.map(key=>csvField(row[key])).join(','));
      data = new Blob(['\uFEFF',lines.join('\r\n'),'\r\n'],{type:'text/csv;charset=utf-8'});
    } else {
      data = new Blob([JSON.stringify(rows,null,2)],{type:'application/json;charset=utf-8'});
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(data);
    link.download = 'FocusIQ-'+stamp+'.'+type;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    exportMenu.open = false;
    exportMenu.querySelector('summary').focus();
  }
  for (const button of exportMenu.querySelectorAll('button')) {
    button.onclick = () => download(button.dataset.export);
  }
  return {records,render};
})();
