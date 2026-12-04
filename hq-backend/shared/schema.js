/* Tabs and columns of the REDLINE Roster HQ sheet. Order matters: the sheet's
 * header row must match. Setup() adds any missing tab or column. */
var SCHEMA = {
  People: ['id', 'name', 'aliases', 'realName', 'email', 'phone', 'instagram', 'roles', 'status', 'blocked', 'genres', 'notes', 'token', 'assetsFolder', 'createdAt'],
  Access: ['personId', 'venue', 'role', 'allowed', 'note'],
  Venues: ['code', 'name', 'area', 'address', 'clientName', 'clientEmail', 'clientCode', 'active', 'notes'],
  Slots: ['venue', 'weekday', 'role', 'position', 'start', 'end', 'order', 'active', 'keepSameDj'],
  Closures: ['venue', 'date', 'note'],
  Events: ['id', 'date', 'name', 'location', 'area', 'crowd', 'brief', 'notes', 'status', 'clientName', 'clientEmail'],
  Shifts: ['id', 'date', 'venue', 'eventId', 'role', 'position', 'start', 'end', 'personId', 'status', 'confirmedAt', 'checkIn', 'actualEnd', 'endSource', 'notes', 'updatedAt', 'promptedAt', 'remindedAt', 'published'],
  Availability: ['at', 'personId', 'date', 'venue', 'role', 'position', 'start', 'answer', 'note'],
  ChangeLog: ['at', 'when', 'shiftId', 'date', 'venue', 'slot', 'fromId', 'from', 'toId', 'to', 'action', 'reason', 'fault', 'faultPersonId', 'noticeHours', 'note', 'by'],
  Requests: ['id', 'type', 'shiftId', 'fromId', 'toId', 'status', 'reason', 'createdAt', 'resolvedAt', 'note'],
  Commands: ['at', 'command', 'date', 'venue', 'slot', 'person', 'time', 'to', 'reason', 'note', 'status', 'result'],
  Upcoming: ['date', 'day', 'venue', 'slot', 'start', 'end', 'dj', 'status', 'notes', 'label'],
  Billing: ['venue', 'client', 'titleName', 'clientAbn', 'bills', 'personId', 'item', 'rate', 'phRate', 'minHours', 'nightlyExtra', 'monthlyFee', 'zeroLines', 'templateId', 'emailTo', 'emailCc', 'emailBcc', 'subject', 'greeting', 'body', 'signoff', 'trackerParty', 'payoutRate', 'active'],
  Invoices: ['id', 'month', 'venue', 'number', 'date', 'total', 'sheetId', 'pdfId', 'draftId', 'createdAt', 'trackerLogged', 'payoutTotal', 'notes'],
  MonthChecks: ['month', 'venue', 'personId', 'status', 'at', 'note'],
  Equipment: ['id', 'item', 'category', 'qty', 'notes', 'active'],
  Hires: ['id', 'itemId', 'qty', 'borrower', 'contact', 'out', 'due', 'returned', 'condition', 'linkedShiftId', 'notes']
};
if (typeof module !== 'undefined') module.exports = SCHEMA;
