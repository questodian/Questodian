-- Upgrade from revision 0006 to 0007: what a character's features give that the sheet had no
-- place for. A bonus to every saving throw (a Paladin's Aura of Protection), and, as text,
-- Damage Resistances, immunities (damage types and conditions), senses (Darkvision, Blindsight,
-- Truesight) and speeds besides walking (Climb, Swim, Fly). Adding columns fires no triggers,
-- so nothing is marked to sync.
ALTER TABLE characters ADD COLUMN save_bonus INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE characters ADD COLUMN resistances VARCHAR DEFAULT '' NOT NULL;
ALTER TABLE characters ADD COLUMN immunities VARCHAR DEFAULT '' NOT NULL;
ALTER TABLE characters ADD COLUMN senses VARCHAR DEFAULT '' NOT NULL;
ALTER TABLE characters ADD COLUMN other_speeds VARCHAR DEFAULT '' NOT NULL;
