# Golf app reference review

This review covers the owner’s seven Creek Golf screenshots. It records the visible interface and the Redhawks workflows it can inform. The [engineering specification](ENGINEERING_SPEC.md) defines the approved scope.

| Screen | Design and visible features | How Redhawks can use the idea |
| --- | --- | --- |
| Home, first screen | A golfer photo, personal greeting and large team name make the home screen feel specific to the team. Browse drills is the clear primary action. A compact next-event card shows the event name, date, course and countdown. Schedule and Team get large shortcuts. | Pair the team mark with a real golfer in red. Put the coach’s assignment, due date and Open practice over the photo. Keep Log a round in reach and show the next assigned round immediately below on phones. |
| Home, lower sections | A recent tournament card uses an event summary and short result rows with right-aligned totals. Temperature, wind and near-term rain have their own strip. The schedule preview links to the full list. | Carry the score hierarchy into our round history and season standings. Show dates, course and verified score source together. The existing next-round and history links already give players a short path to their records. |
| Practice | Search sits above a photo-led index. Quick drills use a 15-minute cutoff. Range, chipping, putting, bunkers and mental game have their own labels and drill counts. | Keep assigned work first. Give each available skill a photo, drill count and link into the searchable library. Prioritize short game and putting, with a direct path to session history. |
| Round | Start round is visually dominant. Make game plan is a separate action. History aligns score and to-par values, with compact date and stat text. A past round can lead to reflection. | Keep score-only entry easy to start and let players add detail when they have it. Use consistent score columns and visible offline status. Weigh any planning or reflection step against the team’s feedback about the effort of logging a round. |
| Team | A team photo and season label establish context. Players and Season switch between views. Roster rows align each player’s place, headshot, name and class year. | Use the clean row hierarchy for coach-approved standings and keep the season and ranking method visible. Roster and photo access would need to follow the school’s student-data decisions. |
| Profile, personal details | Motivation and target have their own rows. Club groups use a two-column grid, short numeric inputs and a single carry-yardage label. Players can leave clubs blank. | Keep progress one tap away in Stats. Keep optional round details in groups so someone who only remembers their total can finish quickly. Club yardages would need a separate decision about who can see them. |
| Profile, resources | The second screen groups a player page, college résumé, schedule, drills, team website and handicap link. Chevrons indicate in-app destinations. A diagonal arrow marks the external link. Team communication codes have copy buttons. | Keep account and export controls in Settings. Link to drills directly from Home. Leave recruiting, outside accounts and team communication codes out of the pilot. |

## What makes the reference easy to scan

At an estimated 393 CSS pixels wide, the screenshots use about 20 pixels of side space and a 12-pixel gap between paired tiles. The photos in Practice are roughly 171 × 104 pixels. The title and count sit at the same lower-left position in each one. A player looking down the grid can compare counts without hunting for them. Redhawks uses slightly taller tiles to leave room for longer skill names and the word “loaded” when more drills are available.

On Home, the high-contrast action sits between the golfer and the next event. The countdown has its own narrow column. On the next screen, the eye can follow the same right edge down the scores. Redhawks uses that edge for days, strokes and the difference from par. A number keeps its context even if a course or event name wraps.

The reference uses teal for navigation and lime for the most important action. Redhawks uses the red in the Texas mark to indicate the active destination and the main action. A white button remains legible against the photograph. The solid header and extra clearance on installed iPhones keep the account controls away from the status bar.

## Shared design choices

- Keep a stable icon-and-label navigation bar with a clearly marked active tab. Use Redhawks’ Texas mark, warm paper surfaces and crimson accents.
- Use type weight and aligned numbers to make scores and dates readable at a glance. Reserve large photographs for team context or skill recognition.
- Give each screen a clear next tap. Keep action buttons, the app header and bottom navigation usable at narrow phone widths and inside device safe areas.
- Preserve the distinction between upcoming assignments, practice rounds and official results. Show where numbers came from and what the sample covers.
- Use the same type and score columns in the sample and player workspace. A large gross score sits over the smaller difference from par. The official row identifies coach confirmation. A pending result has no number and unknown par leaves the gross score on its own.

## Home and navigation

The reference puts the next tournament directly under a golfer photograph with a strong right-aligned countdown. Give the player that hierarchy with the Redhawks photo, a single practice action and an overlapping white card. On Schedule, show date, course, named lineup and an explicit Playing indicator in addition to red. Order rounds by date, with upcoming first and a personal filter. Coaches select players manually and see the difference between announcing a lineup and locking scoring. Preserve the five tabs, opaque safe top inset, visible focus and reduced motion.

Players and coaches use the same compact tab bar on phones. The signed-in coach has five destinations including Team for access and Courses for the library. Keep the 44 px tap areas even on text links like Sign out. Selecting the current tab root should bring a long list back to the top without losing its filters. Use the center of the screen for the task, including one-tap hole choices and legible, aligned scores. Keep custom tee segments and the full date field accessible at narrow widths.

A single row under Next up opens Schedule, Log a round and Swing review. In the fictional sample, Standings takes the place of round entry. Keep the practice photo and use the school colors on the date and active tab. On Practice, separate the two tools from the assignments, library and sessions switch. When the coach has no current assignments, make room for skill photos and avoid another drill prompt. Keep a consistent photo for each skill in the coach directory and player library.

Check 320×740, 375×812, 402×874, 844×390 and 1440×900. Verify long names, text scaling, touch targets and the last row above navigation. Present a loading status during fetch, a useful season or unposted message for empty data, retry on failure, a review note on incomplete records, and a confirmation on successful coach writes. Nonmembers stay in the access flow. Never show prior-user selections after account changes.

The photo carries the assignment and due date. The full title stays on the assignment card in Practice. Home shows up to five names per date with the player first. Schedule and Log a round sit side by side under Next up. On short phones the photo shrinks to keep those controls in reach. Unsent drafts take priority over the photo.

The reference uses the second screen of Home for a compact table of results. Redhawks uses this space for the player's own scores. Course rows open the original cards. The rows below them show how the last few nine-hole or 18-hole totals compare, with the newest at the right in team red. Tapping anywhere on a row opens that length in practice Stats. This works even if a player only recorded a total and has no tournament results.

The five player tabs are Home, Practice, Rounds, Stats and Team. The account controls stay in the header. Stats puts the coach’s three short-game measures close to scoring. The Team view uses only authorized publications. A screen change normally resets scroll and moves focus to the main content. A page can focus its own heading or return the coach to the selected player instead. Editing a filter keeps focus in the field.

On Rounds, a single line between the drafts and the saved lists shows the round type and season. Open it to narrow the list. The two controls stack on narrow phones. Long season names can wrap when the controls are closed. A past scorecard takes the player back to the same list. An unsent draft stays above the filters even when the player is looking through earlier tournaments.

Redhawks serves [DM Sans](https://fonts.google.com/specimen/DM+Sans) and the [font license](../public/dm-sans-license.txt) locally. The installed app caches the typeface and all eight real photographs. The team mark comes from the owner. The stock photos illustrate golf activities without using student photos.

## Practice library direction

The reference makes skill discovery fast. In Redhawks, tapping a photo opens that exact category and pre-fills Search drills. Editing the field switches to a text search across loaded titles and skill labels. Clearing it restores all loaded drills. A player can open a protocol and come back to the same skill or text. When only part of the library is available, counts say how many drills are loaded. A future quick-drill filter would need reliable duration coverage for the current protocols and a bounded way to look it up.

The reference’s Quick drills tile answers “How much can I fit in?” The Redhawks assignment card answers that question before a player opens a drill. The time under its name applies to one session. The number of sessions, deadline and scoring target form a separate row. Players can still see the saved estimate when they open the assignment. The library index has no duration field, so it cannot give a reliable count of short drills.

Real course and equipment photos provide the golf context. The photos are bundled locally for use offline. Practice still opens on the coach’s assignments, where players can check the due date, required sessions and target. [Photo credits](PHOTO_CREDITS.md)

A player can find the same drill through a photo or a coach assignment. When a single match is known, Open assignment is the primary action on the library drill and Log voluntary session is secondary. The assignment keeps the coach’s version and deadline. How to practice starts open above past scores on a phone. A player who already knows the setup can collapse it. Session dates have a short label showing which results belong to the assignment.

The two smaller photographs below a player’s short-game results use the same images and names as the Practice index. Both stay in the same order even if a player logged only a total. This gives a player who wants to practice approaches a direct route to the library without asking them to interpret a small sample first. Each trend row keeps the result and its sample together. On narrow phones the date stays in the left column and the sample wraps below the result.

The sign-in-free sample puts a fictional assignment on Home and opens the same Practice directory and assignment cards as the player app. A visitor can check the drill instructions and see a completed session next to its target before signing in. The sample still opens the full hole-by-hole scorecard for the featured practice round.

## Questions for a practice walkthrough

1. Starting on Home, can a player find what the coach assigned, when it is due and what counts as success? Ask them to show each answer before opening the instructions.
2. At the putting green with no assignment, can a player choose a drill, check how to score it and return to the same skill? Note any repeated searches or backtracking.
3. Can the coach distinguish a voluntary session from an assigned one and tell whether the player met the target on time? Check what the coach would do next.
4. After nine holes, can the player save only a total, find the saved score and tell it apart from an official score? Record time, any missed taps and whether they recognized the sync status.

### Trying the five player tabs

Open the fictional player sample and switch between Home, Practice, Rounds, Stats and Team. Follow the two nine-hole cards into Stats. Five measured approaches contribute to the 16.0 ft average. Changing to 18 holes shows a total with no short-game observations. The skill links stay in the sample and Back restores the selected length. The Team example illustrates what a shared publication looks like, including the current player and a provisional entry. At larger text sizes, standings put each name above the labeled values so columns stay distinct.

## Tour stats in Practice

The coach shared putting and approach charts on 2026-12-13. Practice opens a read-only guide for a player or coach, with the same guide in the fictional player sample. The segmented control separates putt length in feet from approach distance in yards. Putting bars have a common 0–100% scale and visible values. For an approach the two numbers across a row are mean distances left to the hole from different lies. The longer rows have their own disclosure because the population changes.

- [PropGolf putting study](https://www.propgolf.app/blog/how-often-pga-tour-pros-make-putts), October 2026 update. Use the nearest-foot table from 1,034,466 putts. The supplied labels appear shifted. For example, 39.5% belongs to 10 feet. At 8 feet the reported make rate is 52.2%. Display missed putts as the complement of the displayed make rate. Do not treat an individual distance as a range.
- [PropGolf wedge study](https://www.propgolf.app/blog/pga-tour-wedge-proximity-30-to-100-yards), October 2026. The supplied 30–100 yard values match the fairway column. Keep the rough column separate. The study spans 125,921 shots from 2021–26 including missed greens. This is the total sample across lies and distances.
- [PropGolf approach study](https://www.propgolf.app/blog/pga-tour-approach-proximity-by-distance), September 2026. The chart’s longer ranges had overlapping endpoints and no matching source. Use representative fairway distances from a separate analysis of 556,612 regulation approaches on par 4s and 5s. Do not interpolate between distances.

These are contextual figures. A player’s 100-yard proximity covers the first qualifying approach on a hole and can include different lies and shots inside 30 yards. A Tour comparison would need matching shot definitions. Keep player tracking quick and leave drill targets to the coach.

## Coach player profile

The reference’s Team view identifies a player in a short row and gives the season its own view. Redhawks connects each row in the coach's comparison to two views of that player. Round stats keeps the selected scoring filters. Practice aligns measured scores beside the drill and date, and the coach can go straight from the profile to choosing a drill for that player.

## Coach event overview

The reference Home gives the upcoming event and the most recent results their own short sections. Redhawks brings that hierarchy to Performance. Next round shows the event, date and course with a direct route to entries. Results to confirm groups the outstanding scores for the selected comparison and opens the correct score grid. The two sections sit above the comparison so the coach can see the immediate work on a phone.

## Swing review

The supplied reel pairs replay with jumps to specific swing moments. Give the video most of the screen. A tap on the picture starts or pauses playback. Keep the dark viewer, single timeline, high-contrast time labels and compact speed control clear of the swing. Offer Analyze swing and Impact replay below the transport. Keep Takeaway, Top, Delivery and Impact on screen as the four jumps. Use ≈ for a Delivery inferred without a visible level shaft. Keep the speed control and loop picker compact. Keep both clips synchronized through zoom and let the player hold to isolate B. Put comparison controls beside the video in short landscape views. Show progress beneath the visible clip. Open analysis at the top and Impact replay in a ¼× loop. Label estimates and let the golfer correct one moment at a time. Going back to the video restores the previous position. Bring a second swing or licensed pro footage alongside the first clip without cropping the golfer. Tap any introductory still for a larger view. Match the footage and movable guide to the camera angle. Omit unsolicited tips and checkpoint questions. Face-on uses the ball as a reference. Down the line uses the back of the hips.

Joints replaces fixed guides on the first swing. The movement reference uses white and gold joint lines, small angle arcs and a trace on the time slider. Match the overlay to the image the tracker saw. Keep the golfer’s left side gold, the right side white and the hip and shoulder axes teal. Angles controls the knee arcs, projected values, torso tilt and matching knee traces without adding another panel.

Let golfers trace one visible point at a time. Offer a side-by-side view for checking the moving figure against the original and an optional smoothing pass. Keep the original playhead when switching between Joints and 3D. Start in the camera direction with a faceless golfer, red short sleeves, slate trousers, light shoes and a plain cap. Keep the camera angle and 3D surface during timeline drags. Show “Updating…” while waiting and “3D pose unclear” when a frame cannot support the figure. Give the teal shoulders and gold hips a dark outline. Lines toggles both. Let the golfer rotate with a drag or a keyboard-accessible slider and return with Reset view. Label estimates and brief interruptions. In Joints and the original 3D view, Trail draws a thin green path at the visible end of the shaft. Hide the projected club when rotating or looking overhead.

Show Trail beside Guides. Default it on for each new review. Use a thin orange line for the backswing. Once Top is known, switch to teal from there through impact. Add a light outline, a subtle shadow and a dot for the last visible clubhead. Break the line where the club is lost. Keep it anchored to clip A across analysis, playback, pause, scrubbing and resizing. Hide it while placing fixed guides and when looking only at the reference. Explain an unavailable trail without blocking playback.

Open Guides directly from playback. Put the camera angle and Finish above the image, and the drawing tools and a short instruction below it. Offer Auto with the drawing tools and on the initial shaft preview. Suggest a fixed blue head circle for either view and a hip line along a clear back edge down the line. Keep the face-on vertical for the ball. Show Keep and Dismiss. Let the golfer switch to drawing by hand while the tracker loads. Show the shaft as a solid line with a dashed extension and the hip or ball as a dashed vertical line. Keep marks inside the uncropped video. Give the first clip the full viewer while drawing and restore comparison when finished.

On 320×670, 375×812, 402×874, 874×402, 768×1024 and 1440×900 screens, check both pro references, file choice, playback, optional scan progress, manual correction, comparison and clear actions. Show a retry path for unsupported files and keep an existing review on a failed comparison. Use the existing role boundary. Keep the system file chooser independent of the optional Record swing action. Show a silent full-frame preview and a single start/stop control. Keep the original timeline while looping a detected swing. Check keyboard scrubbing, alternative buttons, reduced motion and narrow-screen tab clearance.

## Weekly practice review

Home should answer which drill to work on next. Keep the real photograph and one clear drill action, with the schedule and quick round entry still near the top. The reference app's short rows and aligned scores inspired a compact list with skill photos, a session count and a best for each version. Practice keeps setup, time and target beside the player's credit. Separate this week's activity from overall credit and use a check as well as color. Keep the opaque header and the full system safe area. Trim the added portrait buffer for the installed iPhone app.

Coaches open the weekly view from Assignments. Keep names and totals together and reveal drill comparisons on demand. Preserve the existing assignment controls. While loading, name the pending data. If nothing is due, keep the drill library or assignment list accessible. Show verified rows on partial reads and withhold totals. Offer a retry for failures, confirm saved sessions and return blocked accounts through the existing access screens.

Verify 320×670, 375×812, 402×874, 874×402, 768×1024 and 1440×900. Check long names, enlarged text, focus, reduced motion, safe-area offsets and touch targets.
