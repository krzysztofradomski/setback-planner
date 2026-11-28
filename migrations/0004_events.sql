-- Usage events from the public planner (searches, checked parcels with their address, fit results, designs, house
-- options, finishes, views, device). `visit` is a random id for one page load; nothing identifies a person.
CREATE TABLE events (id INTEGER PRIMARY KEY, day TEXT NOT NULL, at INTEGER NOT NULL, type TEXT NOT NULL, source TEXT NOT NULL, visit TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX events_day ON events(day, type);
