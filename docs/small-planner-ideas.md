# The small planner ideas: which use case each one is for

Asked by the user on 1 Jan 2027: don't build these yet; first see what each is for that shed can't do already, so that it doesn't fill up with features hardly anyone uses. They come from "Reserve days" and "Smaller model items" in `TODO.md`. What shed does today was read from the code and DESIGN on 1 Jan 2027. The user agreed with the verdicts on 1 Jan 2027.

An idea stays if it passes three questions: does it come up every week or for most people? Is today's way wrong or only longer? Could something that exists be stretched instead?

| Idea | The use case | Today | Proposed |
|---|---|---|---|
| **Calendar import** | You have a timetable or a work calendar already, and don't want to type it again | Both ways. It was only the other one: shed wrote a calendar file, and events were typed or pasted as text | **Built, 1 Jan 2027.** File → Import a calendar (.ics), or drop the file on the app (DESIGN.md, Calendar import) |
| **Going home, or not, on one day** | After class you stay at uni to work, or leave at 18:00 and not right away | Commutes are worked out from the events. An event placed at uni until 18:00, with "you can work during it", gets close, but takes some knowing | **Built, 2 Jan 2027.** "Leave at…" on a commute in Today, that day only (DESIGN.md) |
| **Arrive at / leave at** | You land at 14:00: the day begins then | A one-day change says exactly which hours are free; the flight as an event takes its own time. Events before landing are cancelled one by one | **Fold** into the one-day change: it could offer to cancel what falls outside |
| **One class of another kind** | This Friday's practical is theory, so it needs other work | One date can be replaced, with a title and a category of its own. The kind, which the rules for class work read, can't be changed for one date in the app, only in the text | **Fold** into that same editor: one field more |
| **Reserve days** | Sunday is free unless the week can't do without it | Sunday off, and when something doesn't fit you open it; or a buffer, which leaves room every day | **Wait.** A real wish, but it touches the solver's costs, and "what doesn't fit" could simply offer "use Sunday: 2h", with no new setting. Try that first |
| **Event variants** (ride outdoors or indoors) | The same event has two lengths, by season or weather | Two events with dates of their own, or one date changed by hand | **Drop.** One person's case, and the two ways there cover it |
| **Night shift every week** | Work from 22:00 to 06:00 | An event can already end on a later day, and repeat | **Check, then drop** if a weekly one works as it should |
| **An event with a time zone of its own** | A flight leaves in one zone and lands in another | A day, a routine or a range can have a zone; an event is in its day's | **Wait** for calendar import, where the files carry zones |
| **Home between classes when the gap is long** | Three hours between classes, 20 minutes from home | shed assumes you stay out, so home-only work doesn't go there | **Built with it, 2 Jan 2027:** "Go home" on the first class |
| **Commutes in the calendar export, another place to start the day, choosing the commute rule** | The phone's calendar shows the trip; you slept elsewhere | Not there. A routine has a place of its own, which covers being away for days | **Drop** until someone asks |
| **Set time on one date of a repeating task** | It repeats at 9:00 but tomorrow at 11:00 | Works, by pinning that block | **Drop.** It's about the code, not about use |
| **Routines that follow a planned task** | A shower after the ride, when the ride is a task | A routine can follow an event, not a task | **Drop**, or make the ride an event |
| **Branches: compare any two, merge several tasks, take a project** | Trying a what-if and keeping part of it | One task at a time, against the plan you have | **Wait** until branches are used more |

**What is left, in order:** 1. calendar import (built). 2. one choice for the trip home on a day, which covers two of the ideas (built). 3. two small additions to editors that exist (cancel what falls outside a changed day; the kind of one class). 4. "Use Sunday" offered when something doesn't fit. The rest leaves the list, or waits.
