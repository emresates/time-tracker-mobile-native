import type { HelpContent } from '../helpModel';

export const helpEn: HelpContent = {
  groups: {
    start: 'Getting started',
    track: 'Tracking time',
    plan: 'Planning',
    organize: 'Organizing',
    insights: 'Insights',
    alerts: 'Notifications and widget',
    account: 'Account and data',
  },
  articles: [
    {
      id: 'overview', group: 'start', title: 'LifeTracker at a glance',
      summary: 'What each tab is for and where to begin.',
      sections: [
        {
          body: 'LifeTracker does three things: you plan your day, track your time and see where it goes. Everything is saved on this device first and syncs with your account when you are online.',
        },
        {
          title: 'Tabs',
          tips: [
            'Today: your day’s summary, timer, timeline and tasks.',
            'Planner: planned blocks in day, week, month and agenda views.',
            'Track: projects, recent entries, your full history and categories.',
            'Insights: charts, breakdowns and comparisons between periods.',
            'Profile: settings, notifications, your account and this help center.',
          ],
        },
        {
          title: 'Your first 5 minutes',
          steps: [
            'On Today, tap “Start a timer”, pick a category and start.',
            'Stop the timer when you are done; the time is saved as an entry.',
            'Plan a block for tomorrow in the Planner.',
            'Turn on reminders in Notifications.',
          ],
        },
      ],
      action: { label: 'Open the getting started tour', href: '/help/tour' },
      related: ['today', 'timer', 'planner'],
    },
    {
      id: 'today', group: 'start', title: 'The Today screen',
      summary: 'Summary line, week strip, the “+” menu and customizing the screen.',
      sections: [
        {
          title: 'What’s on the screen',
          tips: [
            'Week strip: tap another day to see it; dots mark days with entries or plans.',
            'Summary line: time tracked today, completed plans and finished tasks.',
            'Timer card: start with one tap; the clock icon on the right opens Pomodoro.',
            'Timeline: newest entry first. “Show all” opens the rest.',
            'Tasks: tasks that are due or in progress.',
          ],
        },
        {
          title: 'Adding something quickly',
          steps: ['Tap “+” at the top right.', 'Choose a new task, plan a block or log time manually.'],
        },
        {
          title: 'Customizing the screen',
          steps: [
            'Scroll to the bottom of Today and tap “Customize”.',
            'Show or hide sections and reorder them with the arrows.',
            '“Reset to default” brings back the original layout.',
          ],
          tips: ['The project breakdown is hidden by default; the same information is in Insights.'],
        },
      ],
      related: ['timer', 'manual'],
    },
    {
      id: 'timer', group: 'track', title: 'Tracking time with the timer',
      summary: 'Start, pause, stop, and continue a recent activity with one tap.',
      sections: [
        {
          title: 'Starting a timer',
          steps: [
            'On Today, tap “Start a timer”.',
            'Optionally type what you are working on.',
            'Pick a category. The one you used last is preselected.',
            'Optionally pick a project and task with “Add project”, and tags with “Add tags”.',
            'Tap “Start timer”.',
          ],
          tips: ['Tapping a row under “Recent activities” starts that activity right away.'],
        },
        {
          title: 'While it runs',
          tips: [
            'Pause and Resume: paused time is not counted.',
            'Stop: the time is saved as an entry. On the full-screen timer this button is “Stop and save”.',
            'Moving on to something else? Tap ⇄ (Switch activity): the current entry is saved and the new activity starts at the same moment, no stopping and restarting.',
            'The expand icon on the card opens the timer full screen; you can switch to Focus mode from there.',
            'On iPhone the timer shows on the Lock Screen and in the Dynamic Island.',
          ],
        },
        {
          title: 'Good to know',
          tips: [
            'One timer runs at a time. Starting a new one asks whether to stop the current one.',
            'Starting a timer during a Pomodoro ends the Pomodoro; focus time so far is saved.',
            'You can start and stop without internet; entries sync when you are back online.',
            'Times of entries recorded by the timer are fixed; you can still change project, category, notes and tags.',
          ],
        },
      ],
      action: { label: 'Start a timer', href: '/timer/start' },
      related: ['manual', 'pomodoro', 'categories'],
    },
    {
      id: 'manual', group: 'track', title: 'Logging time manually and editing entries',
      summary: 'Add time you forgot to track, edit and delete entries.',
      sections: [
        {
          title: 'Adding time',
          steps: [
            'On Today, tap “+” and then “Log time manually”. The “+” on the Track tab does the same.',
            'Pick the date, start and end time.',
            'Add a category, project and note, then save.',
          ],
          tips: ['An entry can last up to 31 days and cannot end in the future.', 'You are warned if it overlaps another entry, but you can still save it.'],
        },
        {
          title: 'Working with entries',
          tips: [
            'Tap an entry to edit it.',
            'Swipe an entry right to restart the timer with the same activity.',
            'Swipe it left for edit and delete.',
            'In the history on the Track tab you can search and filter by project, category and source.',
          ],
        },
        {
          title: 'Splitting and merging entries',
          steps: [
            'Tap an entry to open it and tap “Split entry”.',
            'Pick the split time (e.g. make a 3 h entry 2 h + 1 h) and the activity of the second part.',
            'Tap “Split”: the first part keeps the old activity, the second becomes a new entry.',
          ],
          tips: [
            'Entries of the same activity that don’t overlap and are at most 4 hours apart show under “Entries you can merge” on the edit screen; “Merge” makes them one.',
            'A merged entry doesn’t count the gap in between; a split entry shares its pauses between the parts. The total stays the same.',
            'Timer entries can be split too; their times can only be narrowed, never extended.',
          ],
        },
      ],
      action: { label: 'Log time', href: '/entries/edit' },
      related: ['timer'],
    },
    {
      id: 'pomodoro', group: 'track', title: 'Pomodoro and Focus mode',
      summary: 'Focus in rounds with breaks; breaks don’t count in your statistics.',
      sections: [
        {
          title: 'Starting a Pomodoro',
          steps: [
            'On Today, tap the clock icon to the right of the timer card.',
            'Choose what to focus on: a category and optionally a project.',
            'Pick a rhythm: 25/5, 50/10, 90/20 or your own.',
            'Tap “Start Pomodoro”; Focus mode opens.',
          ],
        },
        {
          title: 'How it works',
          tips: [
            'Each focus round is saved as a regular entry tagged “pomodoro”. Breaks are not saved.',
            'A long break comes after a set number of rounds.',
            'Breaks and focus can start automatically; otherwise the next phase waits for you.',
            'An alarm rings at the end of each phase, even when the app is closed.',
            'Closing the app does not lose the session.',
          ],
        },
        {
          title: 'Focus mode',
          tips: [
            'The screen stays on and shows a large countdown.',
            'Leave with the × at the top right or “Leave focus mode” at the bottom. The Pomodoro keeps running.',
            'To silence notifications, turn on the iPhone’s Focus (Do Not Disturb) in Control Center.',
          ],
        },
      ],
      action: { label: 'Start a Pomodoro', href: '/pomodoro' },
      related: ['timer', 'widgets'],
    },
    {
      id: 'planner', group: 'plan', title: 'Planning your day',
      summary: 'Create, move and resize blocks, and start a timer from a plan.',
      sections: [
        {
          title: 'Creating a block',
          steps: [
            'Open the Planner tab and choose the Day view.',
            'Tap an empty time, or use “+” at the top right.',
            'Choose a title, time, duration and color; optionally link a project and category.',
            'Save.',
          ],
        },
        {
          title: 'Working with blocks',
          tips: [
            'Press and hold a block, then drag to move it.',
            'Drag its bottom edge to change the duration.',
            'Mark a block done, or use the play icon to start a timer for it.',
            'Week, Month and Agenda views show what you planned next to what you tracked.',
          ],
        },
      ],
      action: { label: 'Open the planner', href: '/planner' },
      related: ['recurring', 'dayTemplates', 'notifications'],
    },
    {
      id: 'recurring', group: 'plan', title: 'Recurring activities',
      summary: 'Daily, weekday, weekly or custom repeats, and changing a single day.',
      sections: [
        {
          title: 'Creating a repeating block',
          steps: [
            'While creating or editing a block, tap “Repeat”.',
            'Pick a preset, or “Custom…” to set the frequency, days and end.',
            'Save.',
          ],
        },
        {
          title: 'Changing a single day',
          body: 'When you edit or delete a recurring block you are asked where the change applies:',
          tips: ['Only this: just that day.', 'This and following: from that day on.', 'All in series: every occurrence.'],
        },
        {
          tips: ['Recurring blocks sync with your account and show on your other devices.', 'Reminders for recurring activities can be turned on or off separately in Notifications.'],
        },
      ],
      action: { label: 'Plan a block', href: '/planner/edit' },
      related: ['planner', 'dayTemplates'],
    },
    {
      id: 'dayTemplates', group: 'plan', title: 'Copying days and day templates',
      summary: 'Paste a day’s plan onto another day, or save it as a template and apply it with one tap.',
      sections: [
        {
          body: 'In the planner’s Day view, tap the calendar icon at the top right to open “Day actions”. Copying, pasting and templates are there.',
        },
        {
          title: 'Copying a day to another day',
          steps: [
            'Open the day you want to copy and choose “Copy day” in Day actions.',
            'Use the week strip at the top to go to the day you want to paste onto.',
            'Open Day actions again and tap “Paste here”.',
          ],
          tips: ['You can paste the same copy onto as many days as you like. It lasts until the app closes or you copy another day.'],
        },
        {
          title: 'Saving a day as a template',
          steps: [
            'On a day you have planned, choose Day actions > “Save day as template”.',
            'Give it a name (for example “Weekday” or “Gym day”) and save.',
            'On another day, open Day actions and tap the template under “Templates”. Its blocks are added to that day.',
          ],
        },
        {
          title: 'Good to know',
          tips: [
            'Added blocks are ordinary one-off blocks. You can move, edit or delete each of them afterwards.',
            'Blocks already on that day with the same title, time and length are not added again.',
            'After pasting or applying a template, “Undo” in the message removes the added blocks.',
            'Completion is not copied. Recurring blocks are copied as one-off blocks.',
            'Templates sync with your account and show on your other devices. You can keep up to 50 templates, with up to 50 blocks each.',
            'Deleting a template does not delete blocks already added from it.',
          ],
        },
        {
          title: 'Repeat or template?',
          body: 'Use a recurring activity for things you do at the same time every week; it shows up in your calendar by itself. A template suits plans you follow on irregular days (for example “office day” or “home day”).',
        },
      ],
      action: { label: 'Open the planner', href: '/planner' },
      related: ['planner', 'recurring'],
    },
    {
      id: 'projects', group: 'organize', title: 'Projects and tasks',
      summary: 'Manage projects, tasks, subtasks and estimated vs actual time.',
      sections: [
        {
          title: 'Creating a project',
          steps: ['Tap “Projects” on the Track tab, or “All projects” on Today.', 'Add a new project at the top right; choose a name, color and icon.'],
        },
        {
          title: 'Tasks',
          tips: [
            'Add tasks inside a project; give them a due date, priority and estimate.',
            'Swipe a task right to complete it.',
            'Tasks can have subtasks.',
            'Due and in-progress tasks show on Today.',
          ],
        },
        {
          title: 'Tracking and progress',
          tips: [
            'Pick the project and task with “Add project” when starting a timer, and the time counts towards that task.',
            'The project screen shows tracked time, progress and estimate vs actual.',
            'Archive finished projects to hide them; their entries stay.',
          ],
        },
      ],
      action: { label: 'Open projects', href: '/projects' },
      related: ['categories', 'timer'],
    },
    {
      id: 'categories', group: 'organize', title: 'Categories',
      summary: 'Group your time into areas like Work, Study or Fitness.',
      sections: [
        { body: 'Categories group your time independently of projects. They appear as chips when you start a timer and drive the breakdowns in Insights.' },
        {
          title: 'Adding a category',
          steps: [
            'On the start timer screen, tap the “Add category” chip. You can also add one from “Categories” on the Track tab.',
            'Choose a name, color and icon and save. If you came from the timer screen, the new category is selected for you.',
          ],
        },
        { tips: ['Your most used categories come first.', 'Archived categories are not offered for new entries but stay on old ones.'] },
      ],
      action: { label: 'Open categories', href: '/categories' },
      related: ['projects', 'insights'],
    },
    {
      id: 'insights', group: 'insights', title: 'Insights',
      summary: 'Charts, period comparisons, Pomodoro statistics, records and hours.',
      sections: [
        {
          tips: [
            'Choose a period at the top: week, month or year. Use the arrows to move between periods.',
            'Total and daily average are compared with the same span of the previous period.',
            'Slide your finger over the daily or monthly chart to inspect a value.',
            'The breakdown shows your time by project and category.',
            'The “When you work” heatmap shows activity by weekday and hour.',
            '“Planned vs tracked” compares your planned blocks with what you tracked.',
          ],
        },
        {
          title: 'Advanced analytics',
          body: 'Tap “Advanced analytics” at the top of Insights. Choose a date range (last 4 weeks, 3, 6 or 12 months, this year or a custom range) and filters (category, project, tag) at the top; every section follows them.',
          tips: [
            'Long-term trend: your time by day, week or month, and in one sentence whether it is rising or falling.',
            'Period comparison: each category or project in this range against the period of the same length right before it.',
            'Pomodoro: focus time, sessions, completed and interrupted rounds, break time, streaks and focus by hour.',
            'Personal records: best day, week and month, longest entry, longest and current streak (all time).',
            'Averages: per day and per entry, when you usually start and finish your day, and per weekday.',
            'Activity by hour: heatmap, time per hour and time of day (night, morning, afternoon, evening).',
            'Online, the report is computed on the server from all of your account’s data; offline, from this device. The bottom of the screen says which.',
          ],
        },
      ],
      action: { label: 'Open advanced analytics', href: '/analytics' },
      related: ['categories'],
    },
    {
      id: 'notifications', group: 'alerts', title: 'Notifications and quiet hours',
      summary: 'Reminders, summaries, quiet hours and time zone.',
      sections: [
        {
          title: 'Turning them on',
          steps: ['Go to Profile > Notifications.', 'If asked, tap “Allow”.', 'Turn on the kinds you want.'],
        },
        {
          title: 'Kinds of notifications',
          tips: [
            'Before an activity: you choose how early (e.g. 10 min before).',
            'When an activity starts: start the timer right from the notification.',
            'Timer running for a long time: a warning for timers left running.',
            'Pomodoro phase alarms.',
            'Morning plan, daily summary and weekly report: you choose the time and day.',
          ],
        },
        {
          title: 'Quiet hours and time zone',
          tips: [
            'Notifications during quiet hours arrive silently and stay in Notification Center.',
            'Times follow this device’s or your account’s time zone.',
            'Everything is scheduled on this device, so reminders arrive offline too.',
            'Use “Send a test notification” to check your setup.',
          ],
        },
      ],
      action: { label: 'Open notification settings', href: '/settings/notifications' },
      related: ['planner', 'pomodoro'],
    },
    {
      id: 'widgets', group: 'alerts', title: 'Home Screen widget and Live Activity',
      summary: 'See your day on the Home Screen and control the timer without opening the app (iPhone).',
      sections: [
        {
          title: 'Adding the widget',
          steps: [
            'Touch and hold an empty area of the Home Screen.',
            'Tap “Edit” at the top left, then “Add Widget”.',
            'Search for “LifeTracker” and pick small, medium or large.',
            'Tap “Add Widget” and place it.',
          ],
        },
        {
          title: 'What the widget shows',
          tips: [
            'Time tracked today, your next plan and the running timer or Pomodoro.',
            'Pause, resume, stop and skip a Pomodoro phase right on the widget.',
            'Pomodoro phases advance on the widget even when the app is closed.',
          ],
        },
        {
          title: 'Live Activity and Dynamic Island',
          body: 'While a timer or Pomodoro runs, it shows live on the Lock Screen and in the Dynamic Island. It updates when you open the app.',
        },
      ],
      related: ['timer', 'pomodoro'],
    },
    {
      id: 'sync', group: 'account', title: 'Sync and offline use',
      summary: 'Where your data lives, what happens offline and how conflicts are resolved.',
      sections: [
        {
          tips: [
            'Every change is saved on this device first, then synced automatically.',
            'The whole app works offline; changes are sent once you are back online.',
            'The status pill at the top left of Today shows sync status; tap it for details.',
            'Pull down on a screen to sync right away.',
          ],
        },
        {
          title: 'Conflicts',
          body: 'If the same item was changed differently on two devices, nothing is overwritten automatically. In Profile > Data and sync > Needs attention you choose which version to keep.',
        },
        {
          title: 'Before signing out',
          body: 'If there are unsynced changes you are warned when signing out; signing out loses them. Get online and let sync finish first.',
        },
        {
          title: 'Export and import',
          steps: [
            'In Profile > Data and sync > Export, choose “All data” and JSON, then save or share the file.',
            'To restore, tap Import > “Choose a file” on the same screen and pick the JSON file or the CSV files.',
            'Check what is in the file and tap “Import”.',
          ],
          tips: [
            'Importing does not change or delete your existing data; it adds the records from the backup.',
            'Records already in this account are skipped, so importing the same file again does not create copies.',
            'You can also import another account’s backup. Links between projects, tasks, time entries and the planner are kept.',
            'When importing CSV, choose related files together (for example projects, tasks and time entries) to keep their links. Files edited in a spreadsheet, including semicolon-separated ones, are read too.',
            'JSON is the most complete backup; day templates are only in JSON.',
          ],
        },
      ],
      action: { label: 'Open data and sync', href: '/settings/sync' },
      related: ['account'],
    },
    {
      id: 'account', group: 'account', title: 'Account, devices and settings',
      summary: 'Email verification, password, sessions, appearance and language.',
      sections: [
        {
          title: 'Account and security',
          tips: [
            'Verify your email so you can recover your account by email.',
            'Changing your password signs you out on all devices.',
            'The Devices screen lists signed-in devices; sign any of them out.',
            'Deleting your account permanently deletes all of your data on the server.',
          ],
        },
        {
          title: 'Personalization',
          tips: ['Appearance: light, dark or system theme; reduce motion and haptics.', 'Preferences: language, time format, first day of the week and time zone.'],
        },
      ],
      action: { label: 'Open account and security', href: '/settings/account' },
      related: ['sync'],
    },
    {
      id: 'faq', group: 'account', title: 'Frequently asked questions',
      summary: 'Short answers.',
      sections: [
        { title: 'I forgot to stop the timer. What now?', body: 'Stop it, delete the entry and log the right times manually. Turn on the “Timer running for a long time” warning in Notifications so it doesn’t happen again.' },
        { title: 'Why aren’t my breaks in my statistics?', body: 'Pomodoro breaks are deliberately not saved; only focus time counts.' },
        { title: 'Can I run timers on two devices at once?', body: 'No, one timer runs per account. You can stop a timer running on another device from this one.' },
        { title: 'I don’t get notifications.', body: 'Check Profile > Notifications for a permission warning; if permission is off, use “Open Settings” to turn it on in the iPhone settings. Then send a test notification.' },
        { title: 'The widget looks out of date.', body: 'The widget shows most changes by itself; some appear after you open the app once.' },
        { title: 'I want to see the getting started tour again.', body: 'Tap “Getting started tour” at the top of the help center; you can restart it there.' },
      ],
      related: ['timer', 'notifications', 'sync'],
    },
  ],
};
