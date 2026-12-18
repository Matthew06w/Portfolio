/* =========================================================
   ENGINEERING BREAKDOWNS (used by breakdown.html?p=<id>)
   One entry per project. To add another project, copy the edubin
   block and change it.

   model    : the .glb in models/ (Onshape export, metres)
   rot      : [x, y, z] radians, same as in cad-viewer.js
   view     : where the camera starts, as a direction from the model
   parts    : one per part in the .glb, in file order (mesh 0, 1, 2 ...)
     material: how the part looks and what the card says it's made of:
              'pla' (3D print), 'aluminium', 'acrylic', 'wood', 'plastic' (moulded,
              e.g. servos), 'metal'. Colours come from the CAD file, except metals.
     explode: [x, y, z] how far the part moves when exploded,
              in model heights (y = up, -z = the front of EDUBin)
     facts  : [label, value] rows; leave out what you don't know
   system   : how the electronics connect, left to right (not all of it is in the CAD)
   steps    : "How it works" walk-through; parts = which part numbers light up
   ========================================================= */
var BREAKDOWNS = {
  edubin: {
    title: 'EDUBin',
    subtitle: 'AI-powered recycling bin for primary school classrooms',
    project: 'edubin',
    model: 'models/edubin.glb',
    rot: [-Math.PI / 2, 0, 0],
    view: [0.95, 0.55, -1.25],
    summary: 'A camera on top watches each item and a laptop classifies its material with computer vision. The student then presses a switch on the front, and an ESP32 mini drives the tilt mechanism that sorts the item into the correct compartment, while voice and LED cues teach what went where.',
    pipeline: ['Camera', 'Laptop · MobileNetV2', 'Student switch', 'ESP32 mini', '2 × tilt servo', 'Voice / LED feedback'],
    tools: ['Python', 'TensorFlow', 'ESP32', 'Onshape CAD'],
    role: 'Software, electronics, data collection, model training and CAD',
    system: [
      { name: 'Camera', note: 'on the top mount' },
      { name: 'Laptop', note: 'runs MobileNetV2' },
      { name: 'ESP32 mini', note: 'in the switch box' },
      { name: '2 × 9 g servo', note: 'tilt the item' }
    ],
    parts: [
      {
        name: 'Upper housing',
        short: 'Sorting chamber',
        material: 'aluminium',
        desc: 'The top section where an item is dropped in. It holds the item in front of the camera while it is classified, then the tilt mechanism tips it into the right compartment below.',
        explode: [0, 0.34, 0]
      },
      {
        name: 'Lower bin',
        short: 'Collection base',
        material: 'aluminium',
        desc: 'The base of the bin. Sorted items fall into it and are kept apart by the compartment insert.',
        explode: [0, -0.42, 0]
      },
      {
        name: 'Camera mount',
        short: 'Holds the camera',
        material: 'pla',
        desc: 'Holds the camera above the sorting chamber, looking down at each item. The camera is connected to a laptop, which runs the MobileNetV2 model that recognises the item\'s material.',
        facts: [['Camera connected to', 'Laptop (runs the AI model)']],
        explode: [0, 0.7, 0]
      },
      {
        name: 'Compartment insert',
        short: 'Divides materials',
        material: 'pla',
        desc: 'Splits the lower bin into a compartment for each material, so items stay separated after they are sorted.',
        explode: [0, -0.1, 0]
      },
      {
        name: 'Switch box',
        short: '3 switches for the student',
        material: 'plastic',
        desc: 'A white box on the front of the bin. The three switches sit on its face, and the breadboard with the ESP32 mini is housed inside it. After the item is detected, the student presses one of the switches.',
        facts: [['Switches', '3']],
        explode: [0, 0.04, -0.36]
      },
      {
        name: 'Tilt servos',
        short: '2 × 9 g servo',
        material: 'plastic',
        desc: 'Two 9 g servos tilt the platform so the item drops into its compartment. They are driven by an ESP32 mini. One of the two servos is shown in the CAD model.',
        facts: [['Count', '2 (1 shown)'], ['Type', '9 g micro servo'], ['Controlled by', 'ESP32 mini']],
        explode: [0.38, 0.08, 0]
      },

      /* not in the CAD file: built in code at real size (build = breadboard / esp32 / switches)
         attach: which part it is mounted on, which face, and an [across, up] shift in mm */
      {
        name: 'Breadboard',
        short: 'Holds the wiring',
        build: 'breadboard',
        material: 'plastic',
        desc: 'A half-size breadboard inside the switch box. It holds the ESP32 mini and connects it to the servos and switches without soldering.',
        facts: [['Type', 'Half-size, 400 points'], ['Location', 'Inside the switch box'], ['In CAD', 'No, shown for illustration']],
        // inside the switch box: flat against its back wall, facing the front
        attach: { part: 4, face: '-z', inside: true, wall: 2 },
        explode: [0.3, -0.06, -0.3]
      },
      {
        name: 'ESP32 mini',
        short: 'Controls the tilt',
        build: 'esp32',
        desc: 'The microcontroller that drives the two tilt servos. It is plugged into the breadboard inside the switch box, and moves the servos to sort the item into the matching compartment.',
        facts: [['Drives', '2 × 9 g tilt servo'], ['Location', 'Inside the switch box, on the breadboard'], ['In CAD', 'No, shown for illustration']],
        attach: { part: 6, face: '-z' },
        explode: [0.3, -0.06, -0.43]
      },
      {
        name: '3 switches',
        short: 'Student input',
        build: 'switches',
        desc: 'Three switches on the front box. After the item is detected, the student presses one of them.',
        facts: [['Count', '3'], ['In CAD', 'No, shown for illustration']],
        attach: { part: 4, face: '-z' },
        explode: [0, 0.04, -0.48]
      }
    ],
    steps: [
      { title: 'Item goes in', text: 'A student drops an item into the sorting chamber, under the camera.', parts: [0, 2] },
      { title: 'Laptop classifies it', text: 'The camera on the mount sends the image to a laptop, where a MobileNetV2 model trained in TensorFlow predicts the item\'s material.', parts: [2] },
      { title: 'Student presses a switch', text: 'After the item is detected, the student presses one of the three switches on the front box.', parts: [4, 8] },
      { title: 'ESP32 tilts to sort', text: 'An ESP32 mini on the breadboard drives the two servos to tilt the item into the matching compartment.', parts: [7, 6, 5, 0, 3] },
      { title: 'Feedback teaches', text: 'Voice prompts and LED cues tell the student what the item was and where it belongs.', parts: [] }
    ]
  }
};
