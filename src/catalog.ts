// Every job that can be picked without AI, by trade tab. One line each: name | unit | units one worker finishes in an hour | fewest people.
// "!" marks a whole job that already covers its usual parts. The speeds are rough starting points, never local rules or
// guarantees: the page says so, each one can be changed, and a changed speed is reused on the contractor's next job.
export interface CatalogJob { id: string; tab: string; name: string; unit: string; rate: string; min: string; whole: boolean }
export interface Tab { id: string; name: string; jobs: CatalogJob[] }

const TABS: [string, string, string][] = [
  ['roof', 'Roofing', `!Full shingle roof replacement|square|0.28|2
!Full metal roof replacement|square|0.18|2
!Full flat roof replacement|square|0.22|2
!Full tile roof replacement|square|0.1|3
Tear off shingles, one layer|square|1.1|2
Tear off shingles, extra layer|square|1.6|2
Tear off tile or slate|square|0.6|2
Tear off flat roofing|square|0.8|2
Replace roof decking|sq ft|35|2
Underlayment and drip edge|square|2.5|2
Ice and water barrier|sq ft|120|1
Install asphalt shingles|square|0.65|2
Install metal panels|square|0.35|2
Install standing seam metal|square|0.25|2
Install concrete or clay tile|square|0.2|3
Install slate|square|0.12|2
Install wood shakes|square|0.25|2
Install TPO, PVC or EPDM membrane|square|0.6|2
Install modified bitumen|square|0.5|2
Install roof insulation board|square|1.2|2
Roof coating|sq ft|150|1
Flashing|lin ft|15|1
Ridge cap or ridge vent|lin ft|25|1
Pipe boot or roof vent|each|1.5|1
Skylight, install or replace|each|0.17|2
Chimney flashing|each|0.2|1
Roof leak repair|each|0.25|1
Snow guards|each|6|1
Roof inspection|each|0.5|1`],
  ['pool', 'Pools and spas', `!Full gunite pool, no deck|sq ft|1.3|3
!Full vinyl liner pool, no deck|sq ft|2|3
!Full fiberglass pool, no deck|sq ft|2.5|3
Pool layout and excavation|sq ft|12|2
Pool steel|sq ft|6.5|2
Pool plumbing|lin ft|8|1
Gunite or shotcrete shell|sq ft|9|4
Vinyl pool walls and floor|sq ft|5|3
Set fiberglass shell|each|0.04|4
Replace vinyl liner|each|0.08|2
Waterline tile|lin ft|4|1
Coping|lin ft|4|1
Plaster or pebble finish|sq ft|25|3
Drain and acid wash|each|0.12|2
Pool deck, concrete|sq ft|10|3
Pool deck, pavers|sq ft|8|2
Pool deck resurfacing|sq ft|25|2
Pump, filter or heater|each|0.2|1
Pool lights|each|0.33|1
Pool electrical and bonding|each|0.06|1
Automatic cover|each|0.05|2
Safety fence|lin ft|10|2
Water feature|each|0.06|2
Set a hot tub or spa|each|0.1|3
Fill in or remove a pool|sq ft|12|2
Start-up and balancing|each|0.2|1`],
  ['demo', 'Demolition and hauling', `!Gut a house interior|sq ft|14|2
!Tear down a small building|sq ft|20|3
Remove drywall|sq ft|70|1
Remove plaster and lath|sq ft|30|1
Remove a non-bearing wall|lin ft|3|1
Remove cabinets|lin ft|5|1
Remove countertops|lin ft|8|2
Remove tile flooring|sq ft|18|1
Remove wood or plank flooring|sq ft|50|1
Remove carpet and pad|sq ft|120|1
Remove popcorn ceiling|sq ft|35|1
Remove siding|sq ft|50|1
Remove a deck|sq ft|18|2
Remove fencing|lin ft|15|1
Break out concrete slab|sq ft|15|2
Saw-cut concrete|lin ft|25|1
Remove a shed|each|0.08|2
Remove a tub or shower|each|0.25|2
Load and haul debris|cu yd|2|2
Junk removal|cu yd|3|2
Dust barriers and floor protection|sq ft|150|1`],
  ['site', 'Excavation and site work', `Clear light brush|sq ft|250|1
Clear trees and stumps|each|0.2|2
Strip topsoil|cu yd|15|1
Machine excavation|cu yd|12|2
Hand digging|cu yd|0.5|1
Trench for utilities|lin ft|15|2
Backfill and compact|cu yd|8|1
Grade by machine|sq ft|400|1
Grade by hand|sq ft|60|1
Spread gravel base|cu yd|4|1
French drain|lin ft|4|2
Culvert or drain pipe|lin ft|8|2
Catch basin|each|0.12|2
Septic tank and drain field|each|0.02|2
Silt fence|lin ft|40|2
Haul dirt|cu yd|8|1
Drive posts or piles|each|0.5|2`],
  ['concrete', 'Concrete and foundations', `!Slab on grade, complete|sq ft|12|3
!Driveway, complete|sq ft|11|3
!Sidewalk or patio, complete|sq ft|10|2
!Crawlspace or basement walls, complete|lin ft|0.6|3
Footings|lin ft|4|2
Form a slab edge|lin ft|12|1
Form walls|sq ft|10|2
Tie rebar|lb|80|1
Lay wire mesh and vapor barrier|sq ft|120|1
Pour and place|cu yd|1.5|3
Finish concrete|sq ft|50|2
Stamped or colored finish|sq ft|20|3
Concrete steps|each|0.25|2
Piers or post footings|each|0.5|1
Crack repair|lin ft|8|1
Foundation waterproofing|sq ft|30|1
Level or lift a slab|sq ft|25|2
Epoxy floor coating|sq ft|40|1
Polish concrete|sq ft|25|1
Core drilling|each|1|1
Expansion joints|lin ft|30|1`],
  ['masonry', 'Masonry and stone', `Lay concrete block|sq ft|8|2
Lay brick veneer|sq ft|5|2
Stone veneer|sq ft|4|1
Retaining wall, block|sq ft|5|2
Retaining wall, poured|sq ft|4|3
Retaining wall, timber|sq ft|6|2
Repoint mortar joints|sq ft|6|1
Brick repair|sq ft|2|1
Build a chimney|lin ft|0.4|2
Chimney repair|each|0.12|2
Fireplace|each|0.03|2
Outdoor kitchen or fire pit|each|0.05|2
Stucco, three coats|sq ft|10|2
Stucco repair|sq ft|6|1
Glass block|sq ft|2.5|1
Seal masonry|sq ft|120|1`],
  ['frame', 'Framing and structure', `!Wood frame shell, framed and closed in|sq ft|4.5|3
!Garage shell, framed|sq ft|6|3
!Shed, complete|sq ft|3|2
Frame and deck a floor|sq ft|25|2
Frame walls|lin ft|4|2
Sheathe walls|sq ft|60|2
Frame an interior partition|lin ft|5|1
Metal stud wall|lin ft|5|1
Set roof trusses|each|1|3
Frame a roof by hand|sq ft|15|3
Sheathe a roof|sq ft|55|2
House wrap|sq ft|150|2
Beam or header|each|0.2|2
Remove a bearing wall and add a beam|each|0.04|2
Sister or replace joists|each|0.7|2
Subfloor|sq ft|50|2
Stairs, rough|each|0.1|1
Frame a door or window opening|each|0.5|1
Frame a dormer|each|0.025|2
Blocking and backing|lin ft|15|1
Level a floor|sq ft|10|2`],
  ['steel', 'Metal buildings and steel', `!Metal building kit, erected|sq ft|5|4
!Pole barn, erected|sq ft|6|3
Set steel columns|each|0.4|3
Set steel beams|each|0.4|3
Purlins and girts|lin ft|15|2
Metal wall panels|sq ft|30|2
Metal roof panels|sq ft|28|2
Metal roof deck|sq ft|45|2
Welding in the field|lin ft|2.5|1
Steel stairs|each|0.05|2
Handrail or guardrail, steel|lin ft|2.5|2
Mezzanine|sq ft|4|3
Bollards|each|0.4|2
Roll-up or overhead door|each|0.08|2
Loading dock equipment|each|0.05|2`],
  ['newbuild', 'New buildings and additions', `!House, whole build|sq ft|0.4|3
!Garage, whole build|sq ft|1|3
!Room addition, whole build|sq ft|0.45|2
!Guest house or in-law unit|sq ft|0.4|2
!Small commercial building|sq ft|0.45|4
!Commercial space fit-out|sq ft|1.2|3
!Finish a basement|sq ft|2|2
!Finish an attic|sq ft|1.6|2
!Convert a garage to living space|sq ft|1.6|2
!Sunroom or enclosed porch|sq ft|0.8|2
!Barn or workshop|sq ft|1.5|3
Set a manufactured home|each|0.02|4
Supervision|hours|1|1
Layout and survey stakes|each|0.12|2
Temporary fence|lin ft|40|2
Final clean|sq ft|250|1`],
  ['remodel', 'Whole remodels', `!Whole house remodel|sq ft|0.9|2
!Whole house, cosmetic only|sq ft|3|2
!Room renovation: drywall, paint, floors|sq ft|4.2|2
!Apartment turnover|sq ft|10|1
!Office remodel|sq ft|2|2
!Restaurant remodel|sq ft|0.8|3
!Retail store remodel|sq ft|1.5|3
!Mobile home remodel|sq ft|1.3|2
!Laundry room remodel|sq ft|1|1
!Accessibility changes, one bathroom|each|0.014|1`],
  ['bath', 'Bathrooms', `!Full bathroom remodel|sq ft|0.66|1
!Half bath remodel|sq ft|0.8|1
!Tub to shower conversion|each|0.022|1
!New bathroom, added from scratch|sq ft|0.4|1
Bathroom demolition|sq ft|5|1
Shower waterproofing|sq ft|20|1
Shower wall tile|sq ft|4|1
Bathroom floor tile|sq ft|6|1
Shower pan|each|0.15|1
Install a tub|each|0.12|2
Tub or shower surround, panels|each|0.15|1
Vanity and sink|each|0.25|1
Toilet|each|0.5|1
Shower door|each|0.25|2
Shower valve|each|0.25|1
Bath fan|each|0.25|1
Mirror and accessories|each|1.5|1
Regrout and recaulk|sq ft|10|1`],
  ['kitchen', 'Kitchens', `!Full kitchen remodel|sq ft|0.8|1
!Kitchen refresh: doors, paint, counters|sq ft|2|1
Kitchen demolition|sq ft|8|1
Install base cabinets|lin ft|2|2
Install wall cabinets|lin ft|2|2
Reface cabinets|lin ft|1|1
Paint cabinets|lin ft|1.2|1
Kitchen island|each|0.1|2
Laminate countertop|lin ft|4|2
Stone countertop|sq ft|5|3
Butcher block countertop|lin ft|3|2
Backsplash tile|sq ft|4|1
Sink and faucet|each|0.25|1
Install an appliance|each|0.7|1
Range hood and duct|each|0.2|1
Cabinet hardware|each|10|1`],
  ['drywall', 'Drywall and plaster', `!Hang and finish drywall|sq ft|27|2
Hang drywall|sq ft|60|2
Tape and finish drywall|sq ft|50|1
Skim coat|sq ft|45|1
Texture|sq ft|150|1
Patch a small hole|each|1|1
Patch a large hole|each|0.4|1
Plaster repair|sq ft|6|1
Suspended ceiling|sq ft|25|1
Soundproofing layer|sq ft|50|1
Fire-rated wall layer|sq ft|50|2`],
  ['paint', 'Painting and coatings', `!Paint a room, walls, ceiling and trim|sq ft|18|1
!Paint a house exterior|sq ft|60|2
Paint walls, two coats|sq ft|100|1
Paint ceilings|sq ft|100|1
Prime new drywall|sq ft|250|1
Paint trim|lin ft|40|1
Paint a door, both sides|each|0.8|1
Paint a window|each|1|1
Spray paint interior|sq ft|250|1
Exterior prep and scraping|sq ft|60|1
Paint siding|sq ft|90|1
Paint brick or block|sq ft|80|1
Stain a deck|sq ft|80|1
Stain or paint a fence|sq ft|90|1
Hang wallpaper|sq ft|30|1
Remove wallpaper|sq ft|35|1
Pressure wash|sq ft|350|1
Paint structural steel|sq ft|80|1
Line striping|lin ft|150|1
Caulking|lin ft|45|1`],
  ['floor', 'Flooring and tile', `Vinyl plank or laminate|sq ft|40|1
Nail-down hardwood|sq ft|22|1
Glue-down hardwood|sq ft|18|1
Sand and refinish hardwood|sq ft|25|1
Floor tile|sq ft|9|1
Large format or stone tile|sq ft|6|1
Wall tile|sq ft|6|1
Carpet and pad|sq ft|60|1
Carpet tile|sq ft|60|1
Sheet vinyl|sq ft|35|1
Commercial vinyl tile|sq ft|60|1
Rubber flooring|sq ft|40|1
Backer board|sq ft|40|1
Self-leveling|sq ft|60|2
Floor heating mat|sq ft|15|1
Stair treads and risers|each|0.8|1
Baseboard|lin ft|25|1
Transitions|each|2|1
Repair damaged flooring|sq ft|8|1`],
  ['trim', 'Trim, doors and cabinets', `Interior door, prehung|each|0.5|1
Interior door slab|each|0.5|1
Bifold or closet door|each|0.6|1
Pocket door|each|0.15|1
Barn door|each|0.33|1
Door casing|each|1|1
Window casing|each|1|1
Baseboard|lin ft|25|1
Crown molding|lin ft|12|1
Chair rail or picture rail|lin ft|22|1
Wainscoting or panels|sq ft|8|1
Shiplap or wood wall|sq ft|20|1
Built-in shelves|lin ft|0.8|1
Closet system|lin ft|1.5|1
Stair railing|lin ft|1.5|1
Custom cabinets, install|lin ft|1.5|2
Fireplace mantel|each|0.2|1
Door hardware|each|2|1`],
  ['opening', 'Windows and exterior doors', `Replace a window, insert|each|0.4|1
Replace a window, full frame|each|0.2|2
New construction window|each|0.5|2
Bay or bow window|each|0.07|2
Picture window|each|0.14|2
Storm window|each|0.8|1
Egress window|each|0.03|2
Entry door|each|0.17|1
Sliding or patio door|each|0.12|2
French doors|each|0.11|2
Storm or screen door|each|0.4|1
Garage door|each|0.12|2
Garage door opener|each|0.3|1
Commercial metal door and frame|each|0.17|2
Storefront glass|sq ft|6|2
Replace broken glass|each|0.6|1
Storm shutters|each|0.7|1
Weatherstripping|each|1.5|1`],
  ['exterior', 'Siding and gutters', `!Replace siding, with tear-off|sq ft|14|2
Vinyl siding|sq ft|28|2
Fiber cement siding|sq ft|16|2
Wood siding|sq ft|16|2
Metal siding|sq ft|25|2
Engineered wood siding|sq ft|20|2
Soffit|lin ft|10|1
Fascia|lin ft|12|1
Exterior trim|lin ft|12|1
Siding repair|sq ft|8|1
Seamless gutters|lin ft|20|2
Downspouts|each|1.5|1
Gutter guards|lin ft|30|1
Clean gutters|lin ft|60|1
Repair wood rot|lin ft|2|1
Awning|each|0.17|2`],
  ['plumb', 'Plumbing', `!Repipe a house|sq ft|25|1
Rough in a bathroom|each|0.05|1
Rough in a kitchen|each|0.08|1
Water supply line|lin ft|10|1
Drain or waste line|lin ft|6|1
Water heater, tank|each|0.2|1
Water heater, tankless|each|0.12|1
Toilet|each|0.5|1
Sink and faucet|each|0.4|1
Tub or shower fixtures|each|0.25|1
Garbage disposal|each|0.7|1
Dishwasher hookup|each|0.6|1
Clear a drain|each|0.6|1
Replace a sewer line|lin ft|1.5|2
Replace a water main|lin ft|2.5|2
Gas line|lin ft|5|1
Sump pump|each|0.17|1
Hose bib|each|0.6|1
Water softener or filter|each|0.25|1
Fix a leak|each|0.5|1
Floor drain|each|0.17|1
Backflow preventer|each|0.33|1
Irrigation hookup|each|0.25|1`],
  ['electric', 'Electrical', `!Rewire a house|sq ft|14|1
!Wire a new house|sq ft|18|1
Replace a panel|each|0.1|1
Service upgrade|each|0.06|2
Outlet or switch, new|each|0.8|1
Outlet or switch, replace|each|3|1
New circuit|each|0.25|1
Run cable|lin ft|35|1
Run conduit|lin ft|12|1
Recessed light|each|0.9|1
Light fixture|each|1|1
Ceiling fan|each|0.6|1
Smoke or CO alarm|each|1.5|1
EV charger|each|0.17|1
Generator and transfer switch|each|0.05|2
Outdoor or landscape light|each|1|1
Parking lot light pole|each|0.12|2
Exit or emergency light|each|0.8|1
Network or low-voltage cable|each|0.8|1
Security camera|each|0.5|1
Doorbell or thermostat|each|1|1
Commercial light fixture|each|0.8|1
Troubleshooting|hours|1|1`],
  ['solar', 'Solar and batteries', `!Roof solar system, complete|panel|0.35|2
!Ground solar system, complete|panel|0.25|2
Roof mounts and rails|panel|0.9|2
Set panels|panel|1.5|2
Inverter|each|0.12|1
Battery|each|0.07|2
Remove and reset panels|panel|0.6|2
Ground mount posts|each|0.7|2`],
  ['hvac', 'Heating and cooling', `!Replace furnace and AC|each|0.04|2
!New system with ducts|sq ft|20|2
Furnace|each|0.09|2
Central AC condenser|each|0.09|2
Heat pump|each|0.06|2
Mini split, one zone|each|0.1|2
Rooftop unit|each|0.04|3
Metal duct|lin ft|5|2
Flexible duct|lin ft|15|1
Vent or register|each|2|1
Seal ducts|lin ft|15|1
Clean ducts|each|0.4|1
Boiler|each|0.035|2
Radiator or baseboard heater|each|0.25|1
Exhaust fan and duct|each|0.2|1
Dryer vent|each|0.4|1
Thermostat|each|1|1
Commercial kitchen hood|each|0.03|2
Service or tune-up|each|0.6|1`],
  ['insul', 'Insulation and air sealing', `Batt insulation|sq ft|90|1
Blown-in attic insulation|sq ft|180|2
Dense-pack walls|sq ft|50|2
Spray foam|sq ft|90|2
Rigid foam board|sq ft|50|1
Remove old insulation|sq ft|80|1
Crawlspace vapor barrier|sq ft|50|1
Encapsulate a crawlspace|sq ft|18|2
Air sealing|hours|1|1
Pipe insulation|lin ft|25|1
Radiant barrier|sq ft|120|1`],
  ['deck', 'Decks, fences and porches', `!Wood deck, complete|sq ft|3.2|2
!Composite deck, complete|sq ft|2.6|2
!Covered porch, complete|sq ft|1.5|2
!Pergola or gazebo|each|0.04|2
Deck footings|each|0.5|1
Deck framing|sq ft|9|2
Wood deck boards|sq ft|14|1
Composite deck boards|sq ft|11|1
Deck railing|lin ft|2.5|1
Deck stairs|each|0.12|1
Deck repair|sq ft|6|1
Wood privacy fence|lin ft|4|2
Vinyl fence|lin ft|5|2
Chain link fence|lin ft|7|2
Metal or aluminum fence|lin ft|5|2
Farm fence|lin ft|12|2
Gate|each|0.33|1
Screen a porch|sq ft|12|1
Dock or pier|sq ft|2|3
Carport|each|0.05|2`],
  ['land', 'Landscaping and hardscape', `!Paver patio, complete|sq ft|7|2
!Paver walkway, complete|sq ft|6|2
Sod|sq ft|150|1
Seed and straw|sq ft|900|1
Mulch|cu yd|1.3|1
Topsoil spread by hand|cu yd|1.2|1
Plant shrubs|each|2|1
Plant trees|each|0.4|2
Remove a tree|each|0.08|3
Trim trees|each|0.3|2
Grind a stump|each|0.8|1
Sprinkler system|zone|0.15|2
Landscape edging|lin ft|25|1
Decorative stone|cu yd|1|1
Artificial turf|sq ft|15|2
Garden beds|each|0.2|1
Drainage swale|lin ft|12|1
Yard cleanup|hours|1|1
Mowing|sq ft|15000|1
Snow removal|sq ft|1500|1`],
  ['pave', 'Paving and parking lots', `!Asphalt driveway, complete|sq ft|35|4
!Parking lot, complete|sq ft|50|5
!Gravel driveway, complete|sq ft|80|2
Mill or remove asphalt|sq ft|80|3
Asphalt overlay|sq ft|90|4
Sealcoat|sq ft|500|2
Patch a pothole|each|1|2
Fill asphalt cracks|lin ft|70|1
Curb and gutter|lin ft|6|3
Speed bump|each|0.7|2
Parking stops|each|2.5|2
Parking stall striping|each|5|1
Signs and posts|each|0.7|1`],
  ['conveyor', 'Conveyors and equipment', `!Belt conveyor, complete|ft|1.6|2
!Roller or gravity conveyor, complete|ft|2.8|2
!Overhead conveyor, complete|ft|1|3
!Heavy bulk material conveyor, complete|ft|0.5|3
Remove an old conveyor|ft|4|2
Conveyor layout and anchors|ft|10|1
Supports and frames|ft|5|2
Conveyor drive and motor|each|0.12|2
Install or replace a belt|ft|8|2
Splice a belt|each|0.15|2
Replace rollers or idlers|each|2|1
Transfer, merge or diverter|each|0.08|2
Curve or incline section|each|0.1|2
Guards and rails|ft|8|1
Conveyor wiring and sensors|ft|8|1
Control panel|each|0.06|1
Chute or hopper|each|0.07|2
Catwalk or crossover|each|0.05|2
Test and adjust|hours|1|1
Conveyor maintenance visit|hours|1|1
Set a machine|each|0.06|3
Move or rig equipment|each|0.06|4
Level and anchor a machine|each|0.15|2`],
  ['warehouse', 'Warehouse and commercial', `Pallet racking|bay|0.8|2
Remove pallet racking|bay|1.5|2
Shelving|each|1|1
Modular office|sq ft|4|2
Warehouse partition or cage|lin ft|2|2
Dock leveler|each|0.05|2
High-speed door|each|0.05|2
Floor striping|lin ft|80|1
Restroom partitions|each|0.4|2
Commercial sign|each|0.15|2
Office cubicles|each|0.35|2
Assemble furniture|each|0.8|1
Fire sprinkler head|each|0.5|2
Fire alarm device|each|0.8|1
Store fixtures|each|0.6|1
Commercial kitchen equipment|each|0.25|2
Welding or fabrication|hours|1|1`],
  ['restore', 'Damage and restoration', `!Water damage repair, one room|sq ft|1.6|1
!Fire damage repair|sq ft|0.8|2
Water extraction|sq ft|150|1
Set drying equipment|each|3|1
Remove wet drywall|sq ft|50|1
Mold cleanup|sq ft|12|2
Smoke and soot cleaning|sq ft|60|1
Odor sealing|sq ft|150|1
Tarp a roof|sq ft|120|2
Board up an opening|each|0.8|1
Emergency shoring|each|0.2|2
Termite or rot repair|lin ft|1.5|1
Foundation pier|each|0.08|3
Foundation crack injection|lin ft|4|1`],
  ['handy', 'Handyman and cleaning', `Handyman time|hours|1|1
Mount a TV|each|0.7|1
Hang shelves or pictures|each|2|1
Assemble furniture|each|0.8|1
Install blinds|each|2.5|1
Replace a lock|each|1.5|1
Fix a door|each|1|1
Grab bar|each|1.5|1
Caulk a tub|each|1|1
Mailbox or house numbers|each|1|1
Install a window AC|each|1|1
Post-construction cleaning|sq ft|250|1
Deep clean|sq ft|200|1
Window washing|each|5|1
Pressure wash|sq ft|350|1
Move-out clean|sq ft|200|1
Moving help|hours|1|2
Permits and paperwork|hours|1|1
Travel or delivery|hours|1|1`],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const CATALOG: Tab[] = TABS.map(([id, name, text]) => ({
  id, name, jobs: text.split('\n').map(line => {
    const [n, unit, rate, min] = line.split('|'), whole = n.startsWith('!'), title = whole ? n.slice(1) : n;
    return { id: `${id}:${slug(title)}`, tab: id, name: title, unit, rate, min: min === '1' ? '' : min, whole };
  }),
}));
export const ALL_JOBS = CATALOG.flatMap(t => t.jobs);
const byId = new Map(ALL_JOBS.map(j => [j.id, j]));
export const catalogJob = (id: string) => byId.get(id);
/** "Something else" in a tab is stored as `<tab>:other`. */
export const tabOf = (job: string) => CATALOG.find(t => t.id === job.split(':')[0]);
/** Every word typed has to appear in the job or its tab's name. */
export function findJobs(q: string): CatalogJob[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).map(w => (w.length > 3 ? w.replace(/(ing|es|s)$/, '') : w));
  return words.length ? ALL_JOBS.filter(j => { const s = `${j.name} ${tabOf(j.id)!.name}`.toLowerCase(); return words.every(w => s.includes(w)); }) : [];
}
