# Anki: how shed could read it (research, 1 Jan 2027)

Nothing of this is built. The ask (user): tasks for writing and, above all, reviewing flashcards show their own progress and estimate their own time. It should suit any Anki user with no setup beyond choosing a deck.

## In short

**Read a copy of Anki's own file.** No add-on, no account, and Anki can be open or closed. Shed finds the file, the user picks a deck from a list. Everything stays on the computer and shed can't change anything in Anki, since it only ever opens its copy.

## The ways in

| Way | Setup for the user | Anki must be open | Gives | |
|---|---|---|---|---|
| **A copy of `collection.anki2`** | none | no | every card, due day and answer with its time | **proposed** |
| [Anki-Connect](https://github.com/FooSoft/anki-connect) add-on | install an add-on, restart Anki | yes | the same, and Anki's own counts for today | kept in reserve |
| An add-on of ours | the same | yes | anything, FSRS forecasts too | only if the copy fails us |
| AnkiWeb | – | – | nothing: [no API, for its cost](https://forums.ankiweb.net/t/is-there-any-plan-to-expose-rest-api-for-anki/43106) | no |
| AnkiDroid | a permission on the phone | no | deck names and [counts per deck](https://github.com/ankidroid/Anki-Android/blob/main/api/src/main/java/com/ichi2/anki/FlashCardsContract.kt) (`DECK_COUNTS`) | needs a native Android app; shed's phone version is a web page |
| AnkiMobile (iPhone) | – | – | [adding notes, search, sync](https://docs.ankiweb.net/ankimobile/url-schemes); no counts documented | no |

Anki's lead developer, asked about a program that only reads the file: ["You'll either need to close Anki first, or create a copy of the DB to work with."](https://forums.ankiweb.net/t/sqlite-busy-on-database-access/4295) The manual says [never to copy the collection while Anki is open](https://docs.ankiweb.net/files.html). Read beside that answer, it is about keeping or moving a collection; a copy that is read once and thrown away is checked first, and a bad one is only read again.

## Tried (Windows, Anki's library 26.11, a made-up collection; no real one was opened)

- While open, Anki holds the file with an exclusive lock (`sqlite.rs`): reading it directly fails, "database is locked".
- Opening it "as never changing" works and is a **trap**: it skips what is still in `collection.anki2-wal`, so the newest reviews can be missing.
- Copying both files works. The copy passed SQLite's check, and a card answered while Anki was open was in the next copy.
- Cards due today, counted in the copy: 17 and 11, the same as Anki's own.
- Speed: about 10 ms for the small one; for a file of 69 MB with a million reviews, 30 ms to copy and 33 ms to query.

- **On a real collection** (1 Jan 2027, with its owner's permission, on a copy deleted right after, with Anki open): with a few dozen decks, two levels deep, new, due and learning cards were the same as Anki's own in every deck. Copying took 4 ms and reading 18 ms.
- **What that showed:** Anki's limit of new cards a day lowers the count of new cards in most decks, by more than ten times in all. So shed has to read the decks' limits and say "new today" with them; the cards still to learn before an exam are the count without them. Counts for due reviews were the same with and without the limits.

**Not tried:** a copy taken in the middle of a write (the plan: compare size and time before and after, check, try again); macOS and Linux; Anki before its 18th file version; filtered decks, whose cards say their real deck in another column; whether Windows reports each answer as a change to the file at once.

## What can be worked out

- **Reviewing, today:** done is today's answers in the deck, left is what is due and being learned. The bar is done out of done + left, and fills by itself.
- **The time it needs:** each kind of card left × the time the user takes for that kind (first time, again, review), from their last weeks. Anki stops counting at a limit per card and never counts the time between cards, so the real time is longer: once the user has a few reviews timed in shed too, their own ratio corrects it.
- **The coming days:** what is due each day is in the file, but those counts [assume no new cards and no card forgotten](https://docs.ankiweb.net/stats.html), so they are always low. To start from: the higher of that count and the average of the last two weeks.
- **New cards a day until an exam:** [Anki's manual](https://docs.ankiweb.net/faqs/settings-for-using-anki-to-prepare-for-a-large-exam): cards left ÷ days left, after taking off two to four weeks at the end, and some for days missed. For a term's exam the end part would be shorter.
- **Writing:** a card's id is the moment it was made, so the cards made since the task began are known, and how far apart they were made gives the time one takes.

## How others do it

- **Planning inside Anki:** [Deadline Planner](https://ankiweb.net/shared/info/208821342) turns a deck into cards and minutes a day from the user's own answer speeds, apart for learning and reviewing, and adds an allowance. [Deckline](https://github.com/Kwinties/Deckline) gives a daily target per deadline and only reads the collection. Both know cards and neither knows the rest of the week: classes, other work, sleep. That is what shed adds.
- **Progress sent out of Anki:** the Beeminder add-ons ([AnkiMinder](https://forum.beeminder.com/t/ankiminder-automatic-anki-beeminder-reviews/12721)) send reviews done. Their users' trouble: an add-on to keep working through Anki's updates, and phone reviews that arrive only after Anki on the computer has synced.
- **Anki itself** has a [simulator](https://docs.ankiweb.net/deck-options.html) for minutes a day. One user on the forum spends twice what it says, and its result isn't in the file.

## Proposed

1. **Choosing:** in a task or a project, "Cards from Anki": the decks, the likeliest first by name, with how many are due. No folder to find when Anki is in its usual place; with several profiles, the one used last, and it can be changed.
2. **Reviewing** is a short task each day, not one of 3h due on Friday: its length follows the cards due, and it is ticked when none are left.
3. **Writing** is an ordinary task whose bar is the cards made.
4. **By itself:** progress, and the length of *today's* reviews. **Asked first:** everything that moves the plan further ahead ("History needs 25m a day from Monday, not 15").
5. **When:** the app already watches plan files; it would watch Anki's file the same way, only when something is linked.
6. **Phone:** it shows the last numbers the computer wrote in the log, with their time. Reviews done on a phone count once Anki on the computer has synced.
7. **Other apps:** the task knows only "done, left, seconds each", and Anki is one source of it. Another app, or a number typed by hand, can be another. No other app was found with a documented way to read this; not looked at one by one.

**Costs:** something to read SQLite with in the desktop app, which makes it a little larger; and the file's layout isn't promised to stay, so an unknown version must say "can't read this Anki yet" and change nothing.

## Steps, each useful alone

1. Read, in `src-tauri`, and show a deck's counts and minutes on a task. Nothing changes in the plan.
2. The bar fills by itself, for reviewing and for writing.
3. The daily review task, its length from the cards due.
4. The proposal for the days ahead, and new cards a day until an exam.
