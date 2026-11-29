# NetCanvas

A visual tool for documenting networks. It works like Visio or draw.io, but it is built only for network gear. You get three views of the same data:

| View | What it does |
| --- | --- |
| **Topology** (`1`) | Drag devices onto a canvas. To link two devices, drag from one device's edge onto the other. Free ports are picked for you, and fiber is detected from SFP ports. Links show speed and medium (ethernet, fiber, wireless, VPN). Traffic is animated, and a link to an offline device turns red. The view also has auto-layout and PNG export. |
| **Racks** (`2`) | A rack elevation with real U positions. Drag equipment from the library or the "unracked" tray into a slot. The drop preview shows where it will land, and turns red if the gear won't fit. Each device has a faceplate showing its port LEDs, drive bays and UPS display. |
| **Ports** (`3`) | A switch faceplate with odd ports on top and even ports below, in blocks of 12. You can color ports by VLAN, status or speed. Trunk ports are striped, and PoE ports show a bolt. Shift-click selects a range and Ctrl/Cmd-click toggles single ports, so you can edit VLAN, mode, status, speed, PoE and description for many ports at once. A port table shows what is connected to each port, and a VLAN manager lets you add VLANs and set their colors. |

![Topology](docs/topology.png)
![Racks](docs/racks.png)
![Ports](docs/ports.png)

All three views share one project model, so the views stay in sync. For example, a cable you draw in Topology marks both ports as *up* in the Ports view, and changing a rack position updates the rack drawing right away.

## Running it

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # type-check + production bundle in dist/
```

Projects save to your browser's localStorage automatically. Use the toolbar to save or open a `.netcanvas.json` file, start a blank project, or reload the sample network.

**Shortcuts:**
- `Ctrl/Cmd+Z`: undo. `Ctrl/Cmd+Shift+Z` or `Ctrl+Y`: redo.
- `Ctrl/Cmd+D`: duplicate the selected device.
- `Delete`: remove the selection.
- `Esc`: deselect.
- `1`/`2`/`3`: switch views.

## Code layout

```
src/
  types.ts            Project data model (Device, Port, Link, Rack, Vlan)
  catalog.ts          Device kinds: icon, colors, default ports, rack height
  sample.ts           Demo "HQ Network" project
  store.ts            Zustand store: all mutations, undo/redo, persistence
  components/         TopBar, Palette (device library), Inspector, form fields
  views/topology/     React Flow canvas, custom device node and link edge, auto-layout
  views/RackView.tsx  Rack elevations with drag-and-drop mounting
  views/PortsView.tsx Switch faceplate, port editor, VLAN manager
```

Built with React 19, TypeScript, Vite, [@xyflow/react](https://reactflow.dev) and Zustand.

## Ideas for next steps

- Grouping zones on the topology (sites, VLAN areas, DMZ) as background containers
- A rear rack view, PDU outlet mapping, and power and weight budgets
- Cable runs through patch panels (switch port → patch port → wall jack)
- Import from LLDP/CDP neighbor tables or a CSV inventory
- Multi-page projects, SVG/PDF export, and real-time collaboration
