import type { Schedule } from "@/core/schedule";
import type { TourStep } from "./tour";

interface Controls {
  setSideTab: (t: "buckets" | "availability") => void;
  setView: (v: "weeks" | "heatmap" | "explain" | "graph") => void;
  setSelected: (d: string) => void;
  /** the Events view, in the Setup layout */
  showEvents: () => void;
  sched: Schedule | null;
}

/** Tutorial content. Targets are `data-tour` attributes in the planner UI. */
export function tutorialSteps(c: Controls): TourStep[] {
  const busiestDay = () => {
    const days = c.sched?.days ?? [];
    return days.reduce<(typeof days)[number] | null>((best, d) => (!best || d.sessions.length > best.sessions.length ? d : best), null)?.date;
  };

  return [
    {
      title: "Welcome to shed",
      body: (
        <>
          <p>
            shed divides <b>the time you have</b> across <b>what needs it</b>. It is not a to-do list: you say how much time things need (or get), and it works out how much to spend on each, week by week and day by day.
          </p>
          <p>This tour walks through the example plan. Feel free to experiment afterwards: Ctrl+Z undoes anything.</p>
        </>
      ),
    },
    {
      target: "tasks-view",
      onEnter: () => c.setSideTab("buckets"),
      title: "1. What needs your time",
      body: (
        <>
          <p>
            Each row is a piece of work: an exam, a project, a task. Press <b>Tab</b> in a name to make it a part of the row above; a parent adds up its parts.
            The sliders icon opens its dates, <b>deadline</b>, time and what it <b>waits for</b>.
          </p>
          <p>
            <b>How much time</b> can be fixed hours, estimated <b>from content</b> (topics × hours, times difficulty and volume), a weekly rate, a <b>share</b> of whatever time is left, or the leftover on chosen weekdays.
          </p>
          <p>
            <b>Priority</b> decides who gets cut last when time runs out, separately from how much a subject needs.
          </p>
        </>
      ),
    },
    {
      target: "plan-settings-view",
      onEnter: () => c.setSideTab("availability"),
      title: "2. The time you have",
      body: (
        <>
          <p>
            Settings holds the <b>horizon</b>, the dates the plan covers. Your <b>typical week</b> (work time, classes, hours per day) is the <b>Weekly routine</b>, the <b>Calendar</b> shows how it falls on each date, and <b>Events</b>, <b>Markers &amp; changes</b> (a trip, an exam day) and <b>Routines</b> list what&apos;s in them, all in the Setup layout. <b>Text</b> shows them (and, in Tasks, your work) as editable text you can paste in from anywhere.
          </p>
          <p>
            For things you can only estimate, use <b>Approximate</b> rules here, like “3 family dinners” or “80% of days are full days”. They are spread as an average over the affected days.
          </p>
        </>
      ),
    },
    {
      target: "events",
      onEnter: c.showEvents,
      title: "3. What is set, as lists",
      body: (
        <>
          <p>
            <b>Events</b> lists your classes, meetings and appointments; <b>Markers &amp; changes</b> (exam days, trips, reminders) and <b>Routines</b> beside it work the same way. Type to find one, open a row to change it, or press <b>New event</b>.
          </p>
          <p>
            What is in these lists is never moved: your tasks go <b>around</b> it. <b>Text</b> shows a list as lines you can edit, one for each.
          </p>
        </>
      ),
    },
    {
      target: "modifiers",
      title: "4. Reshape the whole plan",
      body: (
        <>
          <p>Quick switches that change the plan without editing your input:</p>
          <p>
            <b>Buffer</b> keeps some time free for surprises. <b>Ramp-up</b> studies more as deadlines approach. <b>Review</b> adds extra time in the last days. <b>Mixing</b> chooses between big single-subject blocks or several subjects a day. <b>Min session</b> avoids useless 15-minute fragments.
          </p>
        </>
      ),
    },
    {
      target: "issues",
      title: "5. Does it fit?",
      body: <p>After every change the plan is solved again. The status line at the bottom says whether everything fits; click it, and Selection says exactly what is short, by how much and by when, so you can add time, lower a demand or change priorities.</p>,
    },
    {
      target: "timeline",
      onEnter: () => c.setView("weeks"),
      title: "6. The timeline",
      body: (
        <>
          <p>
            One bar per day. The grey area is the time you are <b>expected</b> to have; the dashed line is what you <b>know</b> you have. Colours are the plan, and the small triangles mark deadlines.
          </p>
          <p>
            <b>Paint days</b> lets you drag across days to set their hours, e.g. paint a weekend away to 0h.
          </p>
        </>
      ),
    },
    {
      target: "results",
      onEnter: () => c.setView("weeks"),
      title: "7. Your plan",
      body: (
        <>
          <p>
            Below the timeline: hours per subject each week against your capacity, how much of each subject should be done by the end of each week, and a subject × day heatmap.
          </p>
          <p>
            <b>Week</b> shows the plan as a calendar, and Selection explains it in plain words when you click the status line.
          </p>
        </>
      ),
    },
    {
      target: "graph",
      onEnter: () => c.setView("graph"),
      title: "8. How work connects",
      body: (
        <>
          <p>
            <b>Graph</b> shows parts inside their parent and arrows for what waits for what. Drag from the dot on the right of an item to another item to make it wait;
            click an arrow and press Delete to remove it.
          </p>
          <p>The amber chain is what held back the item that finishes last. Click any item to show it in Tasks.</p>
        </>
      ),
    },
    {
      target: "day",
      onEnter: () => {
        c.setView("weeks");
        const d = busiestDay();
        if (d) c.setSelected(d);
      },
      title: "9. A single day",
      body: (
        <>
          <p>Click any day on the timeline: Selection shows it as 15-minute sessions in order.</p>
          <p>
            Below, <b>log what actually happened</b>. Combined with re-planning, the rest of the plan adapts to it.
          </p>
        </>
      ),
    },
    {
      title: "10. Days without clock times",
      body: (
        <>
          <p>
            No routine, a holiday, an odd week? Press <b>Timeline day</b> beside the date in Today and make it a <b>List day</b>: say about how many hours, and get your tasks in order with how long to spend on each, at no set time.
          </p>
          <p>
            <b>I have…</b> says what fits the 30 minutes you have now, and <b>Start</b> times what you do, from task to task. File → <b>New plan: just hours a day</b> starts a plan that has only that.
          </p>
        </>
      ),
    },
    {
      target: "replan",
      title: "11. Planning from today",
      body: <p>Once the plan has started, days before today are what you logged, and every change plans from today on. Work you didn&apos;t log is already back in the plan; Today&apos;s Catch up lists it to tick or skip.</p>,
    },
    {
      target: "history",
      title: "12. History & branches",
      body: (
        <>
          <p>
            Every change is a version. <b>Undo</b> (in Edit, or Ctrl+Z) never throws work away: editing after an undo starts a new path and the old one stays in the history.
          </p>
          <p>
            In <b>Branches</b>, <b>New branch</b> keeps alternative plans (e.g. “more Physics”) and switch between them.
          </p>
        </>
      ),
    },
    {
      target: "file",
      title: "13. Your data",
      body: <p>Everything stays in this browser. In the <b>File</b> menu: load one of the <b>Examples</b> (a student&apos;s finals, or a release split into nested work), <b>Clear</b> to start your own plan, or export/import a plan with its full history as a file.</p>,
    },
    {
      title: "You're set",
      body: <p>Start by clearing the example and adding your own projects and schedule. You can replay this tour from Help → Tour at any time. Every menu item is also in the palette (Ctrl+K), with its keys.</p>,
    },
  ];
}
