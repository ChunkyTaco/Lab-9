# NetworkDraft

A visual tool for documenting networks. It works like Visio or draw.io, but it is built only for network gear. You get three views of the same data:

| View | What it does |
| --- | --- |
| **Topology** (`1`) | Drag devices onto a canvas. To link two devices, drag from one device's edge onto the other. Free ports are picked for you, and fiber is detected from SFP ports. Links show speed and medium (ethernet, fiber, wireless, VPN). Traffic is animated, and a link to an offline device turns red. The view also has auto-layout and PNG export. Each device can be **shown or hidden on the topology** (side panel, or the eye icon on a rack device) without affecting its rack slot, ports or cables. UPS units and patch panels start hidden unless cabled, and the *Hidden* toolbar button shows hidden devices faded so you can bring them back. Gear added from the Racks page gets its own spot on the canvas. |
| **Areas** (on the Topology canvas) | Areas are tinted regions that group devices: **VLAN** areas (linked to a VLAN, with its color, subnet and gateway), **zones** (DMZ, perimeter) and **sites** (buildings, floors). A device belongs to an area when it sits inside it, and areas can be nested. Drag an area by its header to move everything inside it, and drag its corners to resize it. Use the *Area* menu to create one from the selected devices (`Ctrl/Cmd+G`), from a VLAN, or to **auto-group every device by VLAN subnet**. An area warns you when a device's IP falls outside its VLAN's subnet, and its side panel shows how many addresses in the subnet are used. **Sync switch ports** shows, for a VLAN area, which switch ports its devices are cabled to and are not on that VLAN, then fixes them as one undoable step: access ports are moved to the VLAN, and trunks get the VLAN added to their allowed list. A ⇄ badge on the area header counts the ports that are out of sync. |
| **Racks** (`2`) | A rack elevation with real U positions. Drag equipment from the library or the "unracked" tray into a slot. The drop preview shows where it will land, and turns red if the gear won't fit. Each device has a faceplate showing its port LEDs, drive bays and UPS display. |
| **Ports** (`3`) | A switch faceplate with odd ports on top and even ports below, in blocks of 12. You can color ports by VLAN, status or speed. Trunk ports are striped, and PoE ports show a bolt. Shift-click selects a range and Ctrl/Cmd-click toggles single ports, so you can edit VLAN, mode, status, speed, PoE and description for many ports at once. **Add ports** lets you add any number of RJ45, SFP, QSFP, management or console ports, with the name prefix, starting number, speed and PoE you choose; it continues the device's existing numbering and warns about duplicate names. Select any number of ports and press `Delete` (or *Remove N ports*) to delete them; links on those ports are kept but lose their port assignment. A port table shows what is connected to each port, and a VLAN manager lets you add VLANs and set their colors. |

![Topology](docs/topology.png)
![Racks](docs/racks.png)
![Ports](docs/ports.png)
![Areas](docs/areas.png)

All three views share one project model, so the views stay in sync. For example, a cable you draw in Topology marks both ports as *up* in the Ports view, and changing a rack position updates the rack drawing right away.

## Running it

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # type-check + production bundle in dist/
```

Double-click the project name under the logo to rename it. Projects save to your browser's localStorage automatically. Use the toolbar to save or open a `.networkdraft.json` file (older `.netcanvas.json` files still open), start a blank project, or reload the sample network.

**Shortcuts:**
- `Ctrl/Cmd+Z`: undo. `Ctrl/Cmd+Shift+Z` or `Ctrl+Y`: redo.
- `Ctrl/Cmd+D`: duplicate the selected device.
- `Delete`: remove the selection.
- `Ctrl/Cmd+G`: group the selected devices into a new area.
- `Esc`: deselect.
- `1`/`2`/`3`: switch views.

## Code layout

```
src/
  types.ts            Project data model (Device, Port, Link, Rack, Vlan)
  catalog.ts          Device kinds: icon, colors, default ports, rack height
  areas.ts            Area membership, bounds and IPv4 subnet helpers
  sample.ts           Demo "HQ Network" project
  store.ts            Zustand store: all mutations, undo/redo, persistence
  components/         TopBar, Palette (device library), Inspector, form fields
  views/topology/     React Flow canvas, custom device node and link edge, auto-layout
  views/RackView.tsx  Rack elevations with drag-and-drop mounting
  views/PortsView.tsx Switch faceplate, port editor, VLAN manager
```

Built with React 19, TypeScript, Vite, [@xyflow/react](https://reactflow.dev) and Zustand.

## Ideas for next steps

- A rear rack view, PDU outlet mapping, and power and weight budgets
- Cable runs through patch panels (switch port → patch port → wall jack)
- Import from LLDP/CDP neighbor tables or a CSV inventory
- Multi-page projects, SVG/PDF export, and real-time collaboration
