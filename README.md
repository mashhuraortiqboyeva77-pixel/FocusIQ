<p align="center">
  <img src="assets/icons/icon-192.png" width="80" alt="FocusIQ logo">
</p>

<h1 align="center">FocusIQ</h1>

<p align="center">
  A study timer that connects your tasks, time and focus ratings.<br>
  <a href="https://mashhuraortiqboyeva77-pixel.github.io/FocusIQ/"><strong>Open FocusIQ</strong></a> ·
  <a href="#study-analytics">Study analytics</a> ·
  <a href="#run-locally">Run locally</a>
</p>

![FocusIQ desktop timer set for 25 minutes of SQL practice against a mountain lake](screenshots/desktop-timer.jpg)

I built FocusIQ to answer two questions about my study habits. **Where does my study time go? When do I feel most focused?** The app combines a customizable Pomodoro timer with a task list and a dashboard that runs in the browser.

## Try a study session

1. Open **Tasks** and create a task such as *Practice SQL window functions*. Add a subject, priority and due date.
2. Select **Focus** to start a timer for that task. You can mix ambient sounds or work in silence.
3. When the timer ends, rate your focus from 1 to 5, add an optional note and decide whether the task is complete. A task can span several sessions.
4. Open **Insights** to filter by subject and date. Use **History** to revisit individual sessions.

<p align="center">
  <img src="screenshots/mobile-timer.jpg" width="31%" alt="Mobile timer with focus and break controls">
  <img src="screenshots/mobile-tasks.jpg" width="31%" alt="Mobile task list with priorities and tracked time">
  <img src="screenshots/mobile-insights.jpg" width="31%" alt="Mobile dashboard with weekly study totals and daily bars">
</p>

*The desktop and mobile screenshots use sample study records.*

## Study analytics

![Desktop study dashboard with daily duration, subject breakdown, focus trends, distractions, activity and hourly patterns](screenshots/desktop-insights.jpg)

| Metric | How FocusIQ calculates it |
| --- | --- |
| Study time | Adds actual focus time from completed and interrupted sessions. Breaks are excluded. |
| Completed sessions | Counts only sessions marked complete. |
| Average focus | Averages ratings from 1 to 5. Skipped ratings are excluded. |
| Current streak | Counts consecutive local study days ending today or yesterday. The dashboard uses the selected subject’s full history. |
| Distractions | Shows manually logged distractions separately from time away and tab switches. |

For example, finishing a 25-minute session and stopping a second one after 10 minutes gives **35 minutes of study time and one completed session**. Switching tabs to read documentation may be part of the task, so the dashboard keeps those events separate from self-reported distractions.

The hourly comparison uses hours with at least three ratings each. It describes patterns in your own ratings and cannot establish that studying at a particular hour improves performance.

### Export your data

Choose a period and subject in **Insights**, then select **Export**.

- **PDF** creates a report with charts for the selected period.
- **CSV** provides one row per session for spreadsheets, SQL or pandas.
- **JSON** preserves structured session records for further analysis.

Durations are in seconds. New session timestamps are in Unix milliseconds. The `local_date` field groups sessions by calendar day.

<details>
<summary><strong>See the desktop task list</strong></summary>

![Desktop task list showing due dates, priorities and time spent per task](screenshots/desktop-tasks.jpg)

</details>

## Offline use and privacy

Open the app online once so the service worker can cache its resources. You can then use it offline in the same browser. On iPhone, open the live site in Safari and choose **Share → Add to Home Screen**. Enable **Open as Web App** if prompted.

No account is required. FocusIQ stores study records and preferences in browser storage. Devices and site addresses have separate histories. Clearing site data can erase your records, so export important sessions first. Exports may include personal notes.

Background alarms depend on browser and operating system audio policies. A suspended tab may delay or silence an alert.

## Run locally

Clone the repository and start a local server with Python 3.

```bash
git clone https://github.com/mashhuraortiqboyeva77-pixel/FocusIQ.git
cd FocusIQ
python -m http.server 8000 --bind 127.0.0.1
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). You can also open the project in VS Code and run **Live Server**. No package installation or build step is required.

## Implementation

| Files | Role |
| --- | --- |
| `index.html`, `style.css`, `mobile.css` | Responsive HTML and CSS interface |
| `script.js` | Timer, audio, tasks and session storage in vanilla JavaScript |
| `insights.js`, `insights.css` | Session normalization, aggregation, filters and charts |
| `report.js`, `assets/pdf/` | PDF reports using jsPDF and Lato |
| `manifest.webmanifest`, `pwa.js`, `service-worker.js` | Installation and offline caching |

[Sound credits](https://mashhuraortiqboyeva77-pixel.github.io/FocusIQ/assets/audio/credits.html) · [jsPDF license](assets/pdf/jspdf-LICENSE.txt) · [Lato license](assets/pdf/Lato-OFL.txt)

---

Built by [Mashhura](https://github.com/mashhuraortiqboyeva77-pixel) · Business Informatics student at the University of Debrecen
