// All dimensions are PDF points. Load local dependencies only for PDF exports,
// including when FocusIQ is opened directly from the file system.
const FocusPDF = (() => {
  function loadScript(path) {
    return new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.onload = resolve;
      script.onerror = () => reject(new Error('Cannot load '+path));
      script.src = 'assets/pdf/'+path;
      document.head.append(script);
    });
  }

  async function download(data,filename) {
    await Promise.all([
      window.jspdf || loadScript('jspdf.umd.min.js'),
      window.FocusReportFonts || loadScript('lato.js')
    ]);
    const doc = new window.jspdf.jsPDF({
      format:'a4',orientation:'portrait',unit:'pt',compress:true,putOnlyUsedFonts:true,precision:3
    });
    for (const [file,bytes] of Object.entries(window.FocusReportFonts)) {
      doc.addFileToVFS(file,bytes);
      doc.addFont(file,'Lato',file.includes('Bold') ? 'bold' : 'normal');
    }
    doc.setProperties({title:'FocusIQ Study Report',author:'FocusIQ'});
    drawReport(doc,data);
    doc.save(filename);
  }

  function drawReport(pdf, data) {
    const {days,metrics,subjects,total,colors,duration,notes} = data;
    const margin = 38;
    const right = pdf.internal.pageSize.getWidth()-margin;
    const width = right-margin;
    const ink = '#1D2B47', muted = '#53647C', edge = '#DAE2ED';
    const teal = '#157769', purple = '#8165C0', white = '#FFFFFF';
    const heat = ['#EEF2F6','#D5F4EB','#A1E6D1','#65C9AE','#31967E'];
    const range = items => items.length===1 ? items[0].date : items[0].date+' - '+items[items.length-1].date;
    const fullRange = data.period+'   /   '+range(days);

    function text(value,x,y,size=10,color=ink,bold=false,align='left',maxWidth=width) {
      const str = String(value).replace(/[\r\n\t]/g,' ');
      pdf.setFont('Lato',bold?'bold':'normal').setFontSize(size).setTextColor(color);
      const measured = pdf.getTextWidth(str);
      if (measured>maxWidth) pdf.setFontSize(size*maxWidth/measured);
      pdf.text(str,x,y,{align});
    }
    function rule(x,y,x2,y2,color=edge,weight=.65) {
      pdf.setDrawColor(color).setLineWidth(weight).line(x,y,x2,y2);
    }
    function box(x,y,w,h,fill=white,radius=10,border=true) {
      pdf.setFillColor(fill).setDrawColor(edge).setLineWidth(.65);
      pdf.roundedRect(x,y,w,h,radius,radius,border?'FD':'F');
    }
    function dot(x,y,r,color) {
      pdf.setFillColor(color).circle(x,y,r,'F');
    }
    // Keep the full subject readable, including wide 36-character task labels.
    function subjectText(name,x,y,w,align='left') {
      pdf.setFont('Lato','normal').setFontSize(10);
      if (pdf.getTextWidth(name)<=w) return text(name,x,y,10,ink,false,align,w);
      pdf.setFontSize(8.5);
      const lines = pdf.splitTextToSize(name,w);
      if (lines.length===1) return text(name,x,y,8.5,ink,false,align,w);
      text(lines[0],x,y-5,8.5,ink,false,align,w);
      text(lines.slice(1).join(' '),x,y+5,8.5,ink,false,align,w);
    }
    function page(title) {
      if (title!=='Study Report') pdf.addPage();
      dot(margin+14,43,8,'#BDB3F4');
      dot(margin+8,43,8,colors[0]);
      text('FocusIQ',margin+29,48,15,ink,true);
      text('Generated '+data.generated,right,47,9.5,muted,false,'right');
      rule(margin,64,right,64);
      const cover = title==='Study Report';
      text(title,margin,cover?103:96,cover?28:21,ink,true);
      if (cover) {
        text('Period',margin,126,10,muted,true);
        text(fullRange,margin+54,126,10.5,ink,false,'left',width-54);
        text('Subject',margin,143,10,muted,true);
        text(data.subject,margin+54,143,10.5,ink,false,'left',width-54);
      } else {
        text(fullRange,margin,115,9,muted,false,'left',width*.54);
        subjectText(data.subject,right,115,width*.44,'right');
      }
    }
    function footer() {
      const count = pdf.getNumberOfPages();
      for (let i=1; i<=count; i++) {
        pdf.setPage(i);
        rule(margin,793,right,793);
        text('FocusIQ   /   Study Report',margin,811,9,muted,true);
        text('Page '+i+' of '+count,right,811,9,muted,false,'right');
      }
    }
    function cards() {
      const w = (width-27)/4;
      const fills = ['#ECFAF5','#EEF6FF','#FFF4EB','#F4F1FF'];
      metrics.forEach(([label,value,index],i) => {
        const x = margin+i*(w+9);
        box(x,163,w,65,fills[i],10,false);
        dot(x+13,181,3.2,colors[index]);
        text(label,x+21,184,9,muted,true,'left',w-27);
        text(value==='—'?'Not rated':value,x+11,213,18,ink,true,'left',w-22);
      });
    }

    // Use fixed plotting bounds and measured tick labels. Missing ratings have
    // no point and never become the bottom of the rating scale.
    function plot(x,y,w,h,values,labels,kind) {
      const trend = kind==='trend';
      const hours = kind==='hours';
      const peak = Math.max(...values);
      if (!peak) {
        const message = trend ? 'No ratings recorded.' : hours ? 'No start times recorded.' : 'No study time recorded.';
        text(message,x+w/2,y+h/2+3,10,muted,false,'center');
        return;
      }
      const step = [15,30,60,120,300,600,900,1800,3600,7200,10800,21600].find(n=>n*4>=peak)
        || Math.ceil(peak/14400)*3600;
      const min = trend?1:0, max = trend?5:step*4;
      const left = x+38;
      const slot = (w-38)/values.length;
      const ticks = trend?[1,3,5]:[0,step*2,max];
      for (const tick of ticks) {
        const top = y+h-(tick-min)*h/(max-min);
        text(trend || !tick ? tick : duration(tick),left-7,top+3,8.5,muted,false,'right',31);
        rule(left,top,x+w,top);
      }
      const stride = hours?4:Math.ceil(values.length/8);
      let previous;
      values.forEach((value,i) => {
        const center = left+slot*(i+.5);
        if (i%stride===0) {
          const labelX = Math.max(left+12,Math.min(center,x+w-14));
          text(labels[i],labelX,y+h+16,8.5,muted,false,'center',Math.min(46,slot*stride-3));
        }
        if (value==null || !value) return;
        const height = (value-min)*h/(max-min);
        const top = y+h-height;
        if (trend) {
          if (previous) rule(previous.x,previous.y,center,top,'#AD96E7',2);
          dot(center,top,values.length>40 ? 1.65 : 3.1,purple);
          previous = {x:center,y:top};
        } else {
          const bar = Math.min(37,slot*.68);
          box(center-bar/2,top,bar,height,hours?colors[3]:colors[0],Math.min(3,bar/3,height/3),false);
        }
        if (values.length<=8) {
          text(trend ? value.toFixed(1) : duration(value),center,top-7,8.5,trend?purple:teal,true,'center',slot-3);
        }
      });
    }

    function timelines(part,y) {
      const left = margin+16;
      box(margin,y,width,301);
      text('Daily study duration',left,y+24,13,ink,true);
      text(range(part),right-16,y+24,9,muted,false,'right');
      const labels = part.map(day=>new Date(day.key*86400000).toLocaleDateString('en-US',
        {timeZone:'UTC',month:'short',day:'numeric'}));
      plot(left,y+52,width-32,72,part.map(d=>d.time),labels,'daily');
      rule(left,y+157,right-16,y+157);
      text('Focus rating trend',left,y+180,13,ink,true);
      text('Daily average  /  1 to 5',right-16,y+180,9,muted,false,'right');
      plot(left,y+205,width-32,64,part.map(d=>d.rating),labels,'trend');
    }

    // Draw the ring using native PDF paths. The table carries the exact values.
    function distribution() {
      const y = 566;
      box(margin,y,width,193);
      text('Subject distribution',margin+16,y+25,13,ink,true);
      const entries = subjects.length<=6 ? subjects : [
        ...subjects.slice(0,5),['Remaining subjects',subjects.slice(5).reduce((n,s)=>n+s[1],0)]
      ];
      const cx = margin+88, cy = y+106;
      let angle = -Math.PI/2;
      entries.forEach(([name,seconds],i) => {
        const fraction = seconds/total;
        const sweep = 2*Math.PI*fraction;
        const steps = Math.ceil(180*fraction);
        let last = [cx,cy];
        const segments = [];
        for (let j=0; j<=steps; j++) {
          const a = angle+sweep*j/steps;
          const point = [cx+60*Math.cos(a),cy+60*Math.sin(a)];
          segments.push([point[0]-last[0],point[1]-last[1]]);
          last = point;
        }
        pdf.setFillColor(colors[i]).lines(segments,cx,cy,[1,1],'F',true);
        angle += sweep;
        const row = y+53+i*22;
        dot(margin+180,row-3,4,colors[i]);
        subjectText(name,margin+191,row,width-330);
        text(duration(seconds),right-76,row,10,ink,true,'right',66);
        text(percent(fraction),right-17,row,9.5,muted,false,'right');
      });
      dot(cx,cy,42,white);
      text(duration(total),cx,cy+1,13,ink,true,'center',74);
      text('Total time',cx,cy+15,8.5,muted,false,'center');
    }
    function percent(fraction) {
      return fraction<.001?'<0.1%':Number((fraction*100).toFixed(1))+'%';
    }

    // Short periods use calendar rows. Longer periods use a column per week.
    function activity(part,y) {
      const first = part[0].key;
      const offset = (new Date(first*86400000).getUTCDay()+6)%7;
      const weeks = Math.ceil((part.length+offset)/7);
      const maximum = days.reduce((m,d)=>Math.max(m,d.time),0);
      const active = part.filter(d=>d.time>0).length;
      const names = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
      const compact = weeks<=6;
      box(margin,y,width,172);
      text('Study activity',margin+16,y+24,13,ink,true);
      text(range(part),right-16,y+24,9,muted,false,'right');
      const left = margin+64;
      const col = (width-79)/(compact?7:weeks);
      const pitch = compact?Math.min(30,83/weeks):12;
      const top = y+51+(84-pitch*(compact?weeks:7))/2;
      if (compact) {
        names.forEach((name,i)=>text(name,left+col*(i+.5),top-6,8.5,muted,false,'center'));
      } else {
        names.forEach((name,i)=>text(name,left-9,top+9+i*pitch,8,muted,false,'right'));
      }
      part.forEach((d,i)=>{
        const dow = (i+offset)%7;
        const week = Math.floor((i+offset)/7);
        const x = left+col*(compact?dow:week);
        const row = top+pitch*(compact?week:dow);
        if (compact && (!dow || i===0)) {
          text(d.date.split(',')[0],left-9,row+pitch/2+2,8.5,muted,false,'right');
        }
        if (!compact && !dow && new Date(d.key*86400000).getUTCDate()<=7 && week<weeks-1) {
          text(d.date.split(' ')[0],x,top-5,8,muted);
        }
        const level = maximum ? Math.ceil(4*d.time/maximum) : 0;
        box(x,row,col-2,pitch-2,heat[level],2,false);
        if (compact && d.time) text(duration(d.time),x+(col-2)/2,row+pitch/2+2,8,ink,true,'center',col-5);
      });
      text(active+(active===1?' active day':' active days'),margin+16,y+155,9,muted);
      text('0 min',right-144,y+155,8,muted,false,'right');
      heat.forEach((color,i)=>box(right-138+12*i,y+147,10,9,color,2,false));
      text(duration(maximum),right-73,y+155,8,muted,false,'left',57);
    }

    function habits() {
      const y = 322, w = 212, left = margin+w+14;
      const {metrics,awayTime} = data.distractions;
      box(margin,y,w,171);
      text('Distractions',margin+15,y+25,13,ink,true);
      const peak = Math.max(1,...metrics.map(m=>m.total));
      metrics.forEach((m,index)=>{
        const top = y+50+index*39;
        text(m.label,margin+15,top,9.5,ink);
        text(m.count?m.total:'N/A',margin+w-15,top,10,ink,true,'right');
        box(margin+15,top+8,w-30,8,'#EDF1F6',4,false);
        const size = (w-30)*m.total/peak;
        if (size>0) box(margin+15,top+8,size,8,m.color,Math.min(4,size/2),false);
      });
      text('Time away   /   '+(awayTime || 'Not recorded'),margin+15,y+130,9,muted,true);
      text('Tab switches may be study related.',margin+15,y+151,8.5,muted);
      box(left,y,right-left,171);
      text('Most productive hours',left+15,y+25,13,ink,true);
      const peakTime = Math.max(...data.hourly);
      const peakHour = String(data.hourly.indexOf(peakTime)).padStart(2,'0');
      const peakLabel = peakTime && data.hourly.filter(n=>n===peakTime).length===1
        ? '   /   Peak '+peakHour+':00 ('+duration(peakTime)+')' : '';
      text('Local start hour'+peakLabel,left+15,y+43,9,muted,false,'left',right-left-30);
      const labels = data.hourly.map((_,i)=>String(i).padStart(2,'0')+':00');
      plot(left+12,y+62,right-left-26,74,data.hourly,labels,'hours');
    }

    function observations() {
      text('Personalized insights',margin,530,16,ink,true);
      if (!notes.length) {
        text('More rated sessions across days, subjects or hours will help reveal patterns.',margin,557,10,muted);
        return;
      }
      let y = 553;
      for (const [i,note] of notes.entries()) {
        pdf.setFont('Lato','normal').setFontSize(10);
        const lines = pdf.splitTextToSize(note.message,width-20);
        const height = 22+lines.length*13;
        if (y+height>792) {
          page('Personalized insights');
          y = 148;
        }
        rule(margin+2,y-8,margin+2,y+lines.length*13+2,colors[i%colors.length],3);
        text(note.title,margin+14,y,10.5,ink,true);
        lines.forEach((line,n)=>text(line,margin+14,y+14+13*n,10,muted,false,'left',width-19));
        y += height;
      }
    }

    // When the donut groups small subjects, retain every individual total.
    function subjectTable() {
      const perPage = Math.ceil(subjects.length/Math.ceil(subjects.length/23));
      for (let start=0; start<subjects.length; start+=perPage) {
        page('Subject breakdown');
        text('Subject',margin,151,10,muted,true);
        text('Study time',right-80,151,10,muted,true,'right');
        text('Share',right,151,10,muted,true,'right');
        subjects.slice(start,start+perPage).forEach(([name,time],i)=>{
          const y = 178+i*26;
          rule(margin,y-17,right,y-17);
          text(name,margin,y,10,ink,false,'left',width-185);
          text(duration(time),right-80,y,10,ink,true,'right',90);
          text(percent(time/total),right,y,10,muted,false,'right');
        });
      }
    }

    page('Study Report');
    cards();
    if (!total) {
      text('No study sessions match these filters.',margin,276,15,ink,true);
      text('Choose a different date range or subject to see charts and personalized insights.',margin,298,10,muted);
      footer();
      return;
    }

    // No chart is split across pages. Keep the latest period in the summary,
    // with earlier daily detail and additional calendars on continuation pages.
    // Balance date windows so a single leftover day never needs a whole page.
    // Each calendar has one overview chart and up to two pairs of detail charts.
    function splitDates(items,count) {
      const size = items.length/count;
      return Array.from({length:count},(_,i) =>
        items.slice(Math.round(i*size),Math.round((i+1)*size))).reverse();
    }
    const calendars = splitDates(days,Math.ceil(days.length/420)).filter(part=>part.some(d=>d.time)).map(part => {
      const count = Math.ceil(part.length/84);
      // Zero-study days remain in the heatmap. Avoid pages of empty plots
      // when the user has large gaps between study periods.
      const segments = splitDates(part,count%2 ? count : count+1).filter(group=>group.some(d=>d.time));
      return {part,overview:segments.shift(),segments};
    });
    timelines(calendars[0].overview,248);
    distribution();
    text('Study time includes interrupted sessions. The streak counts consecutive local dates in the selected period.',
      margin,780,8.5,muted,false,'left',width);

    page('Study patterns');
    activity(calendars[0].part,135);
    habits();
    observations();
    if (subjects.length>6) subjectTable();
    calendars.forEach(({part,overview,segments},index) => {
      if (index>0) {
        page('Earlier activity');
        activity(part,135);
        timelines(overview,332);
      }
      for (let i=0; i<segments.length; i+=2) {
        page('Daily detail');
        timelines(segments[i],137);
        if (segments[i+1]) timelines(segments[i+1],460);
      }
    });
    footer();
  }

  return {download};
})();
