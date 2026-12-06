# NetworkDraft

A visual tool for documenting networks. It works like Visio or draw.io, but it is built only for network gear. You get four views of the same data:

| View | What it does |
| --- | --- |
| **Topology** (`1`) | Drag devices onto a canvas. To link two devices, drag from one device's edge onto the other. Free ports are picked for you, and fiber is detected from SFP ports. Links show speed and medium (ethernet, fiber, wireless, VPN). Traffic is animated, and a link to an offline device turns red. The view also has auto-layout and PNG export. Each device can be **shown or hidden on the topology** (side panel, or the eye icon on a rack device) without affecting its rack slot, ports or cables. UPS units and patch panels start hidden unless cabled, and the *Hidden* toolbar button shows hidden devices faded so you can bring them back. Gear added from the Racks page gets its own spot on the canvas. |
| **Areas** (on the Topology canvas) | Areas are tinted regions that group devices: **VLAN** areas (linked to a VLAN, with its color, subnet and gateway), **zones** (DMZ, perimeter) and **sites** (buildings, floors). A device belongs to an area when it sits inside it, and areas can be nested. Drag an area by its header to move everything inside it, and drag its corners to resize it. Use the *Area* menu to create one from the selected devices (`Ctrl/Cmd+G`), from a VLAN, or to **auto-group every device by VLAN subnet**. An area warns you when a device's IP falls outside its VLAN's subnet, and its side panel shows how many addresses in the subnet are used. **Sync switch ports** shows, for a VLAN area, which switch ports its devices are cabled to and are not on that VLAN, then fixes them as one undoable step: access ports are moved to the VLAN, and trunks get the VLAN added to their allowed list. A ⇄ badge on the area header counts the ports that are out of sync. |
| **Racks** (`2`) | A rack elevation with real U positions. Drag equipment from the library or the "unracked" tray into a slot. The drop preview shows where it will land, and turns red if the gear won't fit. Each device has a faceplate showing its port LEDs, drive bays and UPS display. |
| **Ports** (`3`) | A switch faceplate with odd ports on top and even ports below, in blocks of 12. You can color ports by VLAN, status or speed. Trunk ports are striped, and PoE ports show a bolt. Shift-click selects a range and Ctrl/Cmd-click toggles single ports, so you can edit VLAN, mode, status, speed, PoE and description for many ports at once. **Add ports** lets you add any number of RJ45, SFP, QSFP, management or console ports, with the name prefix, starting number, speed and PoE you choose; it continues the device's existing numbering and warns about duplicate names. Select any number of ports and press `Delete` (or *Remove N ports*) to delete them; links on those ports are kept but lose their port assignment. A port table shows what each port finally reaches (through patch panels and wall jacks), and a VLAN manager lets you add VLANs and set their colors. The **Config** button generates a Cisco IOS-style config for the switch. |
| **Cable paths** (in Ports) | Patch panel and wall jack ports take one cable on each side, so a run can go switch port → patch panel → wall jack → device. Select a port to see its **full cable path**, patch it to another device or panel with *Connect to…*, or unplug it. Patch panels and jacks stay hidden on the topology, which draws one edge for the whole run with a *via patch-idf2 14* tag. **Port descriptions fill in from the cable path** (e.g. `ws-design-04 eth1 (via jack-2.14 1)`) and update when cables change. Type your own description to keep it; clear it to go back to automatic. |
| **Addressing** (`4`) | IP planning per VLAN. Each subnet is drawn as a grid of addresses: gateway, assigned, DHCP pool, free, and **duplicates in red**. It shows the **next free address**, lets you click any free address to give it to a device, and lists every assignment. A DHCP pool can be set per VLAN. An issues list flags duplicate IPs, private addresses outside any subnet, static addresses inside a DHCP pool, and network/broadcast addresses. Duplicate IPs are also flagged on topology nodes, and the device panel offers the next free address in the device's VLAN. |
| **Power** (device and rack panels) | Every device has a power draw in watts, with a sensible default per type. Plug devices into **UPS or PDU outlets** with one feed per PSU (A+B for redundant gear). A UPS or PDU shows its outlets, its load against capacity, and its **failover load** (what it carries if every partner feed fails). PDUs can be fed from a UPS. Racks have a **power budget** with a draw bar, list anything not plugged in, and PDU faceplates light up used outlets. |

![Topology](docs/topology.png)
![Racks](docs/racks.png)
![Ports](docs/ports.png)
![Areas](docs/areas.png)
![Cable path](docs/cable-path.png)
![Addressing](docs/addressing.png)

All views share one project model, so the views stay in sync. For example, a cable you draw in Topology marks both ports as *up* in the Ports view, and changing a rack position updates the rack drawing right away.

## Running it

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # type-check + production bundle in dist/
```

Double-click the project name under the logo to rename it. Projects save to your browser's localStorage automatically. Use the toolbar to save or open a `.networkdraft.json` file (older `.netcanvas.json` files still open), start a blank project, or reload the sample network.

## Export and import

The **Export** menu in the top bar has:
- **Printable report / PDF**: a print-ready document with the topology, rack elevations, device inventory, VLAN and IP plan, a port map per switch, a cable schedule and power. Pick the sections, then use *Save as PDF* in the print dialog.
- **SVG drawings** of the topology and rack elevations (light or dark). They are vector files that open in Visio, Illustrator, Inkscape or a browser.
- **Switch configs**: Cisco IOS-style config for each switch, router and firewall (VLANs, access/trunk/routed interfaces, descriptions, PoE, shutdown, management SVI and default gateway). Copy one, download one, or download every device in one file. Passwords, AAA and routing are left out on purpose.
- **Spreadsheets (CSV)**: devices, ports (with the far end and full cable path), cables, and the IP plan.
- **Import CSV**: devices, ports or cables, matched by name. Existing items are updated and new ones are added; racks and VLANs that don't exist yet are created. You see a preview of what will change first, and the whole import undoes in one step. Rows pasted from a spreadsheet work, and blank templates are provided.

**Shortcuts:**
- `Ctrl/Cmd+Z`: undo. `Ctrl/Cmd+Shift+Z` or `Ctrl+Y`: redo.
- `Ctrl/Cmd+D`: duplicate the selected device.
- `Delete`: remove the selection.
- `Ctrl/Cmd+G`: group the selected devices into a new area.
- `Esc`: deselect.
- `1`/`2`/`3`/`4`: switch views.

## Code layout

```
src/
  types.ts            Project data model (Device, Port, Link, Rack, Vlan)
  catalog.ts          Device kinds: icon, colors, default ports, rack height
  areas.ts            Area membership, bounds and IPv4 subnet helpers
  cabling.ts          Cable tracing through patch panels / jacks, auto port descriptions
  ipam.ts             Subnet plans, next free IP, duplicate and DHCP checks
  power.ts            Outlet use, source load / failover load, rack power
  exporters/          IOS config, CSV import/export, SVG drawings, printable report
  sample.ts           Demo "HQ Network" project
  store.ts            Zustand store: all mutations, undo/redo, persistence
  components/         TopBar, Palette (device library), Inspector, form fields
  views/topology/     React Flow canvas, custom device node and link edge, auto-layout
  views/RackView.tsx  Rack elevations with drag-and-drop mounting
  views/PortsView.tsx Switch faceplate, port editor, cable path, VLAN manager
  views/AddressingView.tsx  Subnet grid, IP assignments, addressing issues
```

Built with React 19, TypeScript, Vite, [@xyflow/react](https://reactflow.dev) and Zustand.

## Ideas for next steps

- A rear rack view and 0U (vertical) PDUs
- Import from LLDP/CDP neighbor tables
- Config export for other vendors (Juniper, Aruba)
- Multi-page projects and real-time collaboration
