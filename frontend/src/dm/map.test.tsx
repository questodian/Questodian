import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { blankMap, edgeBetween, type MapData } from "../lib/map";
import { MapSvg } from "./map";

/** A 6 × 4 map with a room in the revealed half and things hidden in the fogged half. */
function fogged(): MapData {
  const m = blankMap("square");
  m.grid.cols = 6;
  m.grid.rows = 4;
  m.fog = { on: true, revealed: ["0,0", "1,0", "0,1", "1,1"] };
  m.walls = { "1,0,w": "secret", "4,2,w": "wall" };
  m.tokens = [
    { id: "pip", c: 0, r: 0, name: "Pip", color: "#e5574e", character_id: "pip" },
    { id: "ogre", c: 5, r: 3, name: "Ogre", color: "#3aa7d9" },
  ];
  m.markers = [
    { id: "chest", c: 1, r: 1, icon: "💰", label: "Chest", note: "" },
    { id: "trap", c: 0, r: 1, icon: "⚠️", label: "Trap", note: "", secret: true },
  ];
  m.labels = [{ id: "far", c: 5.5, r: 3.5, text: "Lair", size: 18, color: "#000" }];
  return m;
}

const draw = (map: MapData, players: boolean) => renderToStaticMarkup(<MapSvg map={map} players={players} />);

describe("the players' screen", () => {
  const players = draw(fogged(), true);
  const dm = draw(fogged(), false);

  it("hides what's under fog: tokens, markers, text and walls", () => {
    expect(players).toContain("token:pip");
    expect(players).not.toContain("token:ogre");
    expect(players).not.toContain("Lair");
    expect(dm).toContain("token:ogre");
    expect(dm).toContain("Lair");
    expect((players.match(/fog solid/g) ?? []).length).toBe(20);
  });

  it("hides DM-only markers and shows secret doors as walls", () => {
    expect(players).toContain("Chest");
    expect(players).not.toContain("Trap");
    expect(players).toContain("map-edge wall");
    expect(players).not.toContain("map-edge secret");
    expect(dm).toContain("map-edge secret");
  });
});

describe("the players' screen on hexes", () => {
  it("shows a wall once a hex on either side is revealed, and secret doors as walls", () => {
    const m = blankMap("hex");
    m.grid.cols = 6;
    m.grid.rows = 4;
    m.fog = { on: true, revealed: ["0,0", "1,0"] };
    m.walls = { [edgeBetween(m, [1, 0], [2, 0])]: "secret", [edgeBetween(m, [4, 3], [5, 3])]: "wall" };
    const players = draw(m, true);
    expect((players.match(/class="map-edge /g) ?? []).length).toBe(1);
    expect(players).toContain("map-edge wall");
    expect(draw(m, false)).toContain("map-edge secret");
  });

  it("fogs the gaps along the map's edges, and draws walls over the fog", () => {
    const m = blankMap("hex");
    m.grid.cols = 3;
    m.grid.rows = 2;
    m.fog = { on: true, revealed: ["0,0"] };
    m.walls = { [edgeBetween(m, [0, 0], [1, 0])]: "wall" };
    const players = draw(m, true);
    expect(players).toMatch(/<path d="M0,0H[^"]+" fill-rule="evenodd" class="fog solid"/);
    expect(players.lastIndexOf("fog solid")).toBeLessThan(players.indexOf('class="map-edge '));
    expect(draw({ ...m, fog: { on: false, revealed: [] } }, true)).not.toContain("evenodd");
  });

  it("shows a wall on the grid's border once the hex inside it is revealed", () => {
    const m = blankMap("hex");
    m.grid.cols = 6;
    m.grid.rows = 4;
    m.fog = { on: true, revealed: [] };
    m.walls = { [edgeBetween(m, [0, 2], [-1, 2])]: "wall" };
    expect(draw(m, true)).not.toContain('class="map-edge ');
    m.fog.revealed = ["0,2"];
    expect(draw(m, true)).toContain('class="map-edge wall"');
  });
});
