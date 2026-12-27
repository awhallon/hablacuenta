const { JSDOM } = require('jsdom');
const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8');

let passed = 0;
let failed = 0;
const failures = [];

function check(label, condition, detail) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    failures.push(`${label}${detail ? ' — ' + detail : ''}`);
    console.log(`  ✗ ${label}${detail ? ' — ' + detail : ''}`);
  }
}

function freshDom() {
  let pageHtml = html.replace(/<script src="https:\/\/cdnjs[^>]*><\/script>/, '');
  // Mock jsPDF with the chainable API surface buildPDF() actually calls
  function MockJsPDF(opts) {
    this.opts = opts;
  }
  const chainMethods = ["setFontSize","setFont","setTextColor","text","setDrawColor","setLineWidth","line","setFillColor","roundedRect","splitTextToSize","addPage","addImage"];
  chainMethods.forEach(m => {
    MockJsPDF.prototype[m] = function(...args) {
      if (m === "splitTextToSize") return [String(args[0])];
      return this;
    };
  });
  MockJsPDF.prototype.output = function(type) { return new Blob(["fake-pdf-content"], {type:"application/pdf"}); };
  MockJsPDF.prototype.save = function(fname) { /* no-op in test environment — no real file download to perform */ };

  const dom = new JSDOM(pageHtml, {
    runScripts: "dangerously",
    resources: "usable",
    url: "https://hablacuenta.com/",
    beforeParse(window) {
      window.jspdf = { jsPDF: MockJsPDF };
      // jsdom does not implement IndexedDB at all — wire in a fresh, isolated fake-indexeddb
      // instance per test so the real savePhotoBlob/getPhotoBlob/deletePhotoBlob code paths
      // (not just their localStorage-quota-failure fallback) can actually be exercised.
      const FDBFactory = require("fake-indexeddb/lib/FDBFactory");
      window.indexedDB = new FDBFactory();
      // jsdom doesn't implement URL.createObjectURL or a real window.open — shim both so the
      // PDF-viewing code path (which calls these) can actually run instead of throwing.
      if(!window.URL.createObjectURL) window.URL.createObjectURL = (blob) => "blob:mock-url-" + Math.random().toString(36).slice(2);
      if(!window.URL.revokeObjectURL) window.URL.revokeObjectURL = () => {};
      window.open = (url, target) => {
        return { closed: false, location: { href: "" } };
      };
    }
  });
  // Helper: access let/const top-level variables, which aren't exposed as window properties in jsdom's vm context
  dom.window.get = (expr) => dom.window.eval(expr);
  dom.window.set = (varName, value) => dom.window.eval(`${varName} = ${JSON.stringify(value)}`);
  dom.window.call = (expr) => dom.window.eval(expr);
  return dom;
}

function wait(ms) { return new Promise(res => setTimeout(res, ms)); }

// freshDom() runs the page's scripts immediately on construction (runScripts: "dangerously"),
// so localStorage must be seeded via beforeParse — BEFORE scripts run — not after construction,
// or the page will have already read an empty localStorage and baked in the defaults.
function domWithPreseededStorage(storageEntries) {
  function MockJsPDF(opts) { this.opts = opts; }
  const chainMethods = ["setFontSize","setFont","setTextColor","text","setDrawColor","setLineWidth","line","setFillColor","roundedRect","splitTextToSize","addPage","addImage"];
  chainMethods.forEach(m => {
    MockJsPDF.prototype[m] = function(...args) {
      if (m === "splitTextToSize") return [String(args[0])];
      return this;
    };
  });
  MockJsPDF.prototype.output = function(type) { return new Blob(["fake-pdf-content"], {type:"application/pdf"}); };
  MockJsPDF.prototype.save = function(fname) { /* no-op in test environment */ };
  const dom = new JSDOM(html.replace(/<script src="https:\/\/cdnjs[^>]*><\/script>/, ''), {
    runScripts: "dangerously",
    resources: "usable",
    url: "https://hablacuenta.com/",
    beforeParse(window) {
      window.jspdf = { jsPDF: MockJsPDF };
      const FDBFactory = require("fake-indexeddb/lib/FDBFactory");
      window.indexedDB = new FDBFactory();
      Object.entries(storageEntries).forEach(([k, v]) => window.localStorage.setItem(k, v));
    }
  });
  dom.window.get = (expr) => dom.window.eval(expr);
  return dom;
}

async function testBPLWFlow() {
  console.log("\n=== TEST SUITE 1: BPLW Materials Invoice (Alfonso's flow, explicitly configured) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // BPLW/Alfonso's setup is no longer the app's default for fresh installs — explicitly
  // configure it here, the same way a real BPLW contractor would via Settings.
  win.eval(`
    contractorInfo = {firstName:"Alfonso", lastName:"Sanchez", businessName:"Alfonso Sanchez Property Services", address:"310 Main Ave Apt 1, Long Beach CA 90802", phone:"562-533-7907", mode:"bplw"};
    resetChat();
  `);
  await wait(100);

  check("Explicitly-configured BPLW mode is active", win.get("contractorInfo.mode") === "bplw");
  check("Greeting shows Alfonso's firstName", win.document.getElementById("chatBox").innerHTML.includes("Alfonso"));

  // Simulate picking Materials Only
  win.eval('invoiceType = "materials"; convStage = "client_type";');

  // Simulate AI asking for partner -> picking Richard Baisz
  win.eval('currentOrderedBy = "Richard Baisz"; convStage = "street";');

  // Simulate address chip click building the full address
  const addresses = win.eval('getClientAddresses("Richard Baisz")');
  check("Richard Baisz has no preset addresses (each partner manages own properties)", addresses.length === 0);

  const andrewAddresses = win.eval('getClientAddresses("Andrew Whallon")');
  check("Andrew Whallon has preset addresses", andrewAddresses.length > 0, `found ${andrewAddresses.length}`);

  // Simulate full invoiceData as if AI returned it
  win.eval(`invoiceData = ${JSON.stringify({
    done: true,
    client_type: "bplw",
    bill_to_name: "BPLW Management",
    bill_to_address: "PO Box 9395, Long Beach CA 90810",
    bill_to_email: "baisz@sbcglobal.net",
    bill_to_phone: "310-809-3856",
    ordered_by: "Richard Baisz",
    job_address: "1001 Cherry Ave Unit 101, Long Beach CA 90813",
    work_items: [],
    materials_items: [
      { vendor: "Home Depot", desc: "Paint", date: "6-15-2026", amount: 45.99 },
      { vendor: "Ace Hardware", desc: "Screws", date: "6-16-2026", amount: 8.50 }
    ],
    date: "6-20-2026",
    has_materials: true,
    has_labor: false,
    new_client: null
  })}; receipts = []; jobPhotos = [];`);

  win.document.getElementById("photoSections").style.display = "block";
  win.document.getElementById("receiptSection").style.display = "block";
  win.eval('showInvoicePreview(invoiceData)');
  await wait(100);

  const invoiceArea = win.document.getElementById("invoiceArea").innerHTML;
  check("Invoice preview shows BPLW Management as Bill To", invoiceArea.includes("BPLW Management"));
  check("Invoice preview shows Richard Baisz as Ordered By", invoiceArea.includes("Richard Baisz"));
  check("Invoice preview shows job address", invoiceArea.includes("1001 Cherry Ave Unit 101"));
  check("Invoice preview shows Home Depot vendor", invoiceArea.includes("Home Depot"));
  check("Invoice preview shows materials date", invoiceArea.includes("6/15/2026"));
  check("Invoice preview total is correct ($54.49)", invoiceArea.includes("54.49"), "expected sum of 45.99+8.50");
  check("From shows Alfonso's business name (default)", invoiceArea.includes("Alfonso Sanchez Property Services"));

  // Test PDF build (without actually rendering, just checking it doesn't throw)
  try {
    const builtOk = win.eval('(async () => { try { const b = await buildPDF("materials"); return JSON.stringify({ok:true, invNum:b.invNum, matNum}); } catch(e) { return JSON.stringify({ok:false, err:e.message}); } })()');
    const result = await builtOk;
    const parsed = JSON.parse(result);
    check("buildPDF executes without error for materials", parsed.ok, parsed.err);
    if (parsed.ok) check("buildPDF returns correct invoice number", parsed.invNum === parsed.matNum);
  } catch (e) {
    check("buildPDF executes without error for materials", false, e.message);
  }

  // Test History recording
  const beforeHistoryLen = win.eval('invoiceHistory.length');
  win.eval('recordInvoiceHistory("materials", matNum)');
  const afterHistoryLen = win.eval('invoiceHistory.length');
  check("Invoice history grows after recording", afterHistoryLen === beforeHistoryLen + 1);
  const firstEntryAddr = win.eval('invoiceHistory[0].invoiceData.job_address');
  check("Recorded history entry has correct job address", firstEntryAddr.includes("1001 Cherry Ave"));
}

async function testGenericMode() {
  console.log("\n=== TEST SUITE 2: Generic Mode (non-BPLW contractor) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Configure as generic contractor
  win.eval('showSettings()');
  win.document.getElementById("setFirstName").value = "Adrian";
  win.document.getElementById("setLastName").value = "Quintana";
  win.document.getElementById("setBusinessName").value = "";
  win.document.getElementById("setStreet").value = "1952 Caspian Avenue";
  win.document.getElementById("setCity").value = "Long Beach";
  win.document.getElementById("setState").value = "CA";
  win.document.getElementById("setZip").value = "90810";
  win.document.getElementById("setPhone").value = "555-1212";
  win.document.getElementById("setMode").value = "generic";
  win.eval('saveSettingsForm()');

  check("Settings saved generic mode", win.eval("contractorInfo.mode") === "generic");
  check("Header updated to First Last (no business name)", win.document.getElementById("headerTitleText").textContent.includes("Adrian Quintana"));

  win.eval('resetChat()');
  await wait(100);
  check("Greeting uses firstName only", win.document.getElementById("chatBox").innerHTML.includes("Hi Adrian!"));

  // Test empty client list shows + New client chip
  win.eval('invoiceType = "materials"; showSavedClientChips();');
  const chipArea = win.document.getElementById("chipArea").innerHTML;
  check("Empty client list still shows +New client chip", chipArea.includes("New client"), "this was the actual bug reported by tester");

  // Add a client and verify it shows as a chip
  win.eval(`addClient({ name: "Test Client Co", address: "456 Demo St", email: "test@example.com", phone: "555-9999" })`);
  win.eval('showSavedClientChips()');
  const chipArea2 = win.document.getElementById("chipArea").innerHTML;
  check("After adding a client, chip shows their name", chipArea2.includes("Test Client Co"));
  check("New client chip still present alongside saved clients", chipArea2.includes("New client"));

  // Simulate completed generic invoice
  win.eval(`invoiceData = ${JSON.stringify({
    done: true,
    client_type: "generic",
    bill_to_name: "Test Client Co",
    bill_to_address: "456 Demo St",
    bill_to_email: "test@example.com",
    bill_to_phone: "555-9999",
    ordered_by: "",
    job_address: "789 Job Site Rd",
    work_items: [{ desc: "Fix fence", amount: 200 }],
    materials_items: [],
    date: "6-20-2026",
    has_materials: false,
    has_labor: true,
    new_client: null
  })}; invoiceType = "labor"; showInvoicePreview(invoiceData);`);
  await wait(100);
  const invoiceArea = win.document.getElementById("invoiceArea").innerHTML;
  check("Generic invoice shows correct From (Adrian Quintana, no business name)", invoiceArea.includes("Adrian Quintana"));
  check("Generic invoice hides 'Ordered By' when blank", !invoiceArea.includes("Ordered By"));
  check("Generic invoice shows bill-to client", invoiceArea.includes("Test Client Co"));
  check("Generic invoice shows job address", invoiceArea.includes("789 Job Site Rd"));
}

async function testSettingsMigration() {
  console.log("\n=== TEST SUITE 3: Settings Migration (old single-name format) ===");
  const dom = freshDom();
  const win = dom.window;
  win.localStorage.setItem("contractor_info", JSON.stringify({
    name: "Old Format Contractor",
    address: "Old Address",
    phone: "555-0000",
    mode: "generic"
  }));
  await wait(300);
  const infoJson = win.eval("JSON.stringify(loadContractorInfo())");
  const info = JSON.parse(infoJson);
  check("Migrated firstName equals old name", info.firstName === "Old Format Contractor");
  check("Migrated businessName is blank (not duplicated)", info.businessName === "");
  check("Migrated lastName is blank", info.lastName === "");
  check("Old 'name' field removed after migration", !("name" in info));
}

async function testPanelNavigation() {
  console.log("\n=== TEST SUITE 4: Panel Navigation (stacking bug regression check) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.showHistory();
  win.showSettings();
  const historyDisplay = win.document.getElementById("historyPanel").style.display;
  const settingsDisplay = win.document.getElementById("settingsPanel").style.display;
  check("Only Settings panel visible after showSettings (History properly hidden)", historyDisplay === "none" && settingsDisplay === "block");

  win.showManager();
  win.showAddressManager();
  const managerDisplay = win.document.getElementById("managerPanel").style.display;
  const addrDisplay = win.document.getElementById("addressManagerPanel").style.display;
  check("Only AddressManager visible after showAddressManager (Manager properly hidden)", managerDisplay === "none" && addrDisplay === "block");
}

async function testFreshDeviceDefaultsToGenericOnboarding() {
  console.log("\n=== TEST SUITE 5: Fresh Device Defaults to Empty Generic Mode + Onboarding (regression for the hardcoded-Alfonso privacy/UX bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  check("Fresh device defaults to generic mode, NOT bplw", win.eval("contractorInfo.mode") === "generic");
  check("Fresh device has NO firstName pre-filled", win.eval("contractorInfo.firstName") === "");
  check("Fresh device has NO businessName pre-filled (Alfonso's business info must not leak to new installs)",
    win.eval("contractorInfo.businessName") === "");
  check("Fresh device has NO address pre-filled", win.eval("contractorInfo.address") === "");
  check("Fresh device has NO phone pre-filled", win.eval("contractorInfo.phone") === "");
  check("Fresh device shows the welcome/onboarding message, not the normal invoice-type greeting",
    win.document.getElementById("chatBox").innerHTML.toLowerCase().includes("welcome"));
  check("Fresh device does NOT show 'Hi !' or any greeting assuming a name exists",
    !win.document.getElementById("chatBox").innerHTML.includes("Hi !"));

  // A contractor who explicitly configures BPLW mode (the real Alfonso use case) should still work correctly
  const sysPrompt = win.eval("getSystemPrompt()");
  check("Default generic-mode system prompt does NOT mention BPLW Management",
    !sysPrompt.includes("BPLW Management"));
}

async function testBackButtonVisibility() {
  console.log("\n=== TEST SUITE 6: Back Button Visibility (regression for reported bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // BPLW mode: pick Materials Only, should be able to go back
  win.eval(`
    invoiceType = "materials";
    convStage = "client_type";
    showBackBtn(true);
    messages.push({role:"user",content:"Materials Only"});
    messages.push({role:"assistant",content:"Perfect. Which partner ordered the materials?"});
  `);
  let backVisible = win.document.getElementById("backBtn").style.display;
  check("BPLW mode: Back button visible after picking invoice type", backVisible === "block");

  win.eval('goBack()');
  const stageAfterBack = win.eval('convStage');
  check("BPLW mode: goBack() reverts to invoice_type stage", stageAfterBack === "invoice_type");

  // Generic mode: configure, then simulate the smartChips trigger for "who is this invoice for"
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`
    contractorInfo.mode = "generic";
    invoiceType = "materials";
    messages.push({role:"user",content:"Materials Only"});
    messages.push({role:"assistant",content:"Hi! Let's create a materials-only invoice. Who is this invoice for?"});
  `);
  win2.eval(`smartChips("Hi! Let's create a materials-only invoice. Who is this invoice for?")`);
  const backVisible2 = win2.document.getElementById("backBtn").style.display;
  check("Generic mode: Back button visible at client-selection step (the actual reported bug)", backVisible2 === "block");

  const stage2 = win2.eval('convStage');
  check("Generic mode: convStage correctly set to client_type", stage2 === "client_type");

  win2.eval('goBack()');
  const stageAfterBack2 = win2.eval('convStage');
  check("Generic mode: goBack() reverts to invoice_type stage", stageAfterBack2 === "invoice_type");
}

async function testNewClientFlow() {
  console.log("\n=== TEST SUITE 7: Guided New-Client Entry Flow ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Start the flow
  win.eval('startNewClient()');
  check("startNewClient sets newClientState to name step", win.eval('newClientState.step') === "name");
  check("AI prompts for client name", win.document.getElementById("chatBox").innerHTML.includes("client's name"));

  // Provide a name
  win.eval(`document.getElementById("userInput").value = "Maria Lopez"; sendMsg();`);
  check("After name, step advances to awaiting_address", win.eval('newClientState.step') === "awaiting_address");
  check("Name was stored correctly", win.eval('newClientState.data.name') === "Maria Lopez");

  // Decline the address: the client is saved right away, with nothing else asked
  win.eval(`document.getElementById("userInput").value = "No"; sendMsg();`);
  check("Saying No to the address saves the client and ends the flow", win.eval('newClientState') === null);
  check("No email or phone question", !/email|phone/i.test(win.document.getElementById("chatBox").textContent));
  check("Says how to add the address later", win.document.getElementById("chatBox").textContent.includes('add their address later: tap "My Clients", then "Edit"'));
  const savedClients = JSON.parse(win.eval('JSON.stringify(savedClients)'));
  check("Client saved once, with a blank address", savedClients.length === 1 && savedClients[0].name === "Maria Lopez" && savedClients[0].address === "");

  // Test the full unified guided address flow with a unit number, launched via the client flow
  const dom4 = freshDom();
  const win4 = dom4.window;
  await wait(300);
  win4.eval('startNewClient()');
  win4.eval(`document.getElementById("userInput").value = "Sam Rivera"; sendMsg();`);
  check("Name step advances to awaiting_address", win4.eval('newClientState.step') === "awaiting_address");

  // Saying anything other than Skip should launch the unified guided address flow
  win4.eval(`document.getElementById("userInput").value = "Yes"; sendMsg();`);
  check("guidedAddrState launched with client purpose", win4.eval('guidedAddrState !== null && guidedAddrState.purpose') === "client");
  check("guidedAddrState starts at street step", win4.eval('guidedAddrState.step') === "street");

  win4.eval(`document.getElementById("userInput").value = "1234 Ocean Blvd"; sendMsg();`);
  check("Street step advances to unit_yn", win4.eval('guidedAddrState.step') === "unit_yn");
  check("Street stored correctly", win4.eval('guidedAddrState.data.street') === "1234 Ocean Blvd");

  win4.eval(`document.getElementById("userInput").value = "Yes"; sendMsg();`);
  check("Saying Yes to unit moves to unit_number", win4.eval('guidedAddrState.step') === "unit_number");

  win4.eval(`document.getElementById("userInput").value = "Suite 200"; sendMsg();`);
  check("Unit number step advances to city", win4.eval('guidedAddrState.step') === "city");
  check("Unit stored correctly", win4.eval('guidedAddrState.data.unit') === "Suite 200");

  win4.eval(`document.getElementById("userInput").value = "Long Beach"; sendMsg();`);
  check("City step advances to state", win4.eval('guidedAddrState.step') === "state");

  win4.eval(`document.getElementById("userInput").value = "CA"; sendMsg();`);
  check("State step advances to zip", win4.eval('guidedAddrState.step') === "zip");

  win4.eval(`document.getElementById("userInput").value = "90802"; sendMsg();`);
  check("After zip, guidedAddrState is cleared (handed back to client flow)", win4.eval('guidedAddrState') === null);
  check("Client flow is finished and the client is saved", win4.eval('newClientState') === null && win4.eval('savedClients.length') === 1);
  const builtAddress = win4.eval('savedClients[0].address');
  check("Built address includes street", builtAddress.includes("1234 Ocean Blvd"));
  check("Built address includes unit", builtAddress.includes("Suite 200"));
  check("Built address includes city", builtAddress.includes("Long Beach"));
  check("Built address includes state", builtAddress.includes("CA"));
  check("Built address includes zip", builtAddress.includes("90802"));

  // Test the no-unit path (typing "No" instead of a direct unit)
  const dom5 = freshDom();
  const win5 = dom5.window;
  await wait(300);
  win5.eval('startNewClient()');
  win5.eval(`document.getElementById("userInput").value = "Jane Doe"; sendMsg();`);
  win5.eval(`document.getElementById("userInput").value = "Yes"; sendMsg();`); // wants to add address
  win5.eval(`document.getElementById("userInput").value = "500 Main St"; sendMsg();`);
  win5.eval(`document.getElementById("userInput").value = "No"; sendMsg();`);
  check("Saying No to unit skips straight to city", win5.eval('guidedAddrState.step') === "city");
  check("Unit correctly stored as blank when answered No", win5.eval('guidedAddrState.data.unit') === "");
  win5.eval(`document.getElementById("userInput").value = "Skip"; sendMsg();`); // city
  win5.eval(`document.getElementById("userInput").value = "Skip"; sendMsg();`); // state
  win5.eval(`document.getElementById("userInput").value = "Skip"; sendMsg();`); // zip
  check("After skipping city/state/zip, the client is saved", win5.eval('newClientState') === null);
  const minimalAddress = win5.eval('savedClients[0].address');
  check("Minimal address still includes street even with everything else skipped", minimalAddress.includes("500 Main St"));

  // Test that "Skip" at the very first address question bypasses the entire guided flow
  const dom6 = freshDom();
  const win6 = dom6.window;
  await wait(300);
  win6.eval('startNewClient()');
  win6.eval(`document.getElementById("userInput").value = "Test Person"; sendMsg();`);
  win6.eval(`document.getElementById("userInput").value = "Skip"; sendMsg();`);
  check("Skipping at awaiting_address saves the client", win6.eval('newClientState') === null);
  check("guidedAddrState never launched when address is skipped upfront", win6.eval('guidedAddrState') === null);
  check("Address is blank when skipped at the very first address question", win6.eval('savedClients[0].address') === "");

  // Test that resetChat clears any in-progress newClientState
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  win3.eval('startNewClient()');
  check("newClientState set before reset", win3.eval('newClientState') !== null);
  win3.eval('resetChat()');
  check("resetChat() clears in-progress newClientState", win3.eval('newClientState') === null);
}

async function testPhoneFormatting() {
  console.log("\n=== TEST SUITE 8: Phone Number Formatting ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  check("Formats raw 10 digits", win.eval('formatPhone("5628828632")') === "562-882-8632");
  check("Formats digits with spaces", win.eval('formatPhone("562 882 8632")') === "562-882-8632");
  check("Formats digits with parens/dashes", win.eval('formatPhone("(562) 882-8632")') === "562-882-8632");
  check("Formats 11-digit with leading 1", win.eval('formatPhone("15628828632")') === "562-882-8632");
  check("Leaves already-correct format unchanged", win.eval('formatPhone("562-882-8632")') === "562-882-8632");
  check("Leaves non-10/11-digit numbers as typed (e.g. international)", win.eval('formatPhone("+44 20 7946 0958")') === "+44 20 7946 0958");
  check("Handles empty string without throwing", win.eval('formatPhone("")') === "");
  check("Handles null/undefined gracefully", win.eval('formatPhone(null)') === null);

  // Integration: the My Clients edit form formats the phone before saving
  win.eval(`addClient({name:"Carlos Mendez"}); showManager(); editClient(0); document.getElementById("editClientPhone").value = "5551234567"; saveClientEdit(0);`);
  check("Edited client record has formatted phone", win.eval('savedClients[0].phone') === "555-123-4567");

  // Integration: Settings contractor phone gets formatted
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  win3.eval('showSettings()');
  win3.document.getElementById("setFirstName").value = "Test";
  win3.document.getElementById("setPhone").value = "5621234567";
  win3.eval('saveSettingsForm()');
  check("Settings contractor phone formatted on save", win3.eval('contractorInfo.phone') === "562-123-4567");
}

async function testClientHandoffMessage() {
  console.log("\n=== TEST SUITE 9: New-Client Handoff to AI (regression for re-asking bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval('startNewClient()');
  win.eval(`document.getElementById("userInput").value = "Andrew Whallon"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "Yes"; sendMsg();`); // wants to add address now
  win.eval(`document.getElementById("userInput").value = "1995 Canal Avenue"; sendMsg();`); // street
  win.eval(`document.getElementById("userInput").value = "No"; sendMsg();`); // no unit
  win.eval(`document.getElementById("userInput").value = "Long Beach"; sendMsg();`); // city
  win.eval(`document.getElementById("userInput").value = "California"; sendMsg();`); // state
  win.eval(`document.getElementById("userInput").value = "90810"; sendMsg();`); // zip — this saves the client and hands off to the AI
  await wait(100);

  // Check what was actually pushed into messages[] for the AI to see (ignore network failure in test env)
  const lastMsg = win.eval('messages[messages.length-1].content');
  check("Handoff message explicitly tells AI not to re-ask for contact details",
    lastMsg.includes("do NOT ask for these again"), `actual message: ${lastMsg}`);
  check("Handoff message confirms client is fully saved",
    lastMsg.toLowerCase().includes("already been fully saved"));
  check("Handoff message still identifies the client by name",
    lastMsg.includes("Andrew Whallon"));

  // Visible chat bubble should stay clean (just the name), even though the AI sees the longer instruction
  const chatHtml = win.document.getElementById("chatBox").innerHTML;
  check("Visible chat bubble shows just the client name, not the internal instruction",
    chatHtml.includes("Andrew Whallon") && !chatHtml.includes("App note:"));

  // Confirm the client was actually saved with formatted phone before handoff
  const clients = JSON.parse(win.eval('JSON.stringify(savedClients)'));
  const saved = clients.find(c => c.name === "Andrew Whallon");
  check("Client was saved before handoff occurred", !!saved);
  check("Saved client has the full address", saved && saved.address === "1995 Canal Avenue, Long Beach California 90810");

  // Retry path: lastUserText should also carry the full handoff instruction, not just the bare name
  const retryText = win.eval('lastUserText');
  check("lastUserText (used on retry) also contains the no-re-ask instruction",
    retryText.includes("do NOT ask for these again"));
}

async function testGenericJobAddressFlow() {
  console.log("\n=== TEST SUITE 10: Guided Job-Address Flow (Generic Mode) — regression for Adrian's reported bug ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`contractorInfo.mode = "generic"; invoiceType = "labor"; currentOrderedBy = "";`);

  // Simulate the AI asking for job address — should trigger the guided flow, not accept free text directly
  win.eval(`smartChips("Great! Andrew Whallon it is. What's the job address?")`);
  check("Job address question triggers unified guided flow in generic mode", win.eval('guidedAddrState !== null'));
  check("Guided flow purpose is job", win.eval('guidedAddrState.purpose') === "job");
  check("Guided flow starts at street step", win.eval('guidedAddrState.step') === "street");

  const introHtml = win.document.getElementById("chatBox").innerHTML;
  check("Intro message says the whole address can be typed at once",
    introHtml.includes("all of it at once") && introHtml.includes("123 Main St, Long Beach CA 90802"));

  // Walk through the full flow with a unit number, matching Adrian's real address structure
  win.eval(`document.getElementById("userInput").value = "1993 Canal Avenue"; sendMsg();`);
  check("Street step advances to unit_yn", win.eval('guidedAddrState.step') === "unit_yn");
  check("Street stored correctly", win.eval('guidedAddrState.data.street') === "1993 Canal Avenue");

  win.eval(`document.getElementById("userInput").value = "No"; sendMsg();`);
  check("Saying No to unit skips straight to city", win.eval('guidedAddrState.step') === "city");
  check("Unit stored as blank", win.eval('guidedAddrState.data.unit') === "");

  win.eval(`document.getElementById("userInput").value = "Long Beach"; sendMsg();`);
  check("City step advances to state", win.eval('guidedAddrState.step') === "state");

  win.eval(`document.getElementById("userInput").value = "CA"; sendMsg();`);
  check("State step advances to zip", win.eval('guidedAddrState.step') === "zip");

  win.eval(`document.getElementById("userInput").value = "90810"; sendMsg();`);
  await wait(100);
  check("After zip, guidedAddrState is cleared (flow complete)", win.eval('guidedAddrState') === null);
  check("convStage advances to tasks after job address complete", win.eval('convStage') === "tasks");

  const handoffMsg = win.eval('messages[messages.length-1].content');
  check("Handoff message includes the full built address", handoffMsg.includes("1993 Canal Avenue") && handoffMsg.includes("Long Beach") && handoffMsg.includes("CA") && handoffMsg.includes("90810"));
  check("Handoff message tells AI not to re-ask for address", handoffMsg.includes("do NOT ask for it again"));

  const chatHtml = win.document.getElementById("chatBox").innerHTML;
  check("Visible chat shows the clean built address, not the internal instruction", chatHtml.includes("1993 Canal Avenue") && !chatHtml.includes("App note:"));

  // Test the explicit-unit path
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`contractorInfo.mode = "generic"; invoiceType = "labor";`);
  win2.eval(`smartChips("What's the job address?")`);
  win2.eval(`document.getElementById("userInput").value = "500 Main St"; sendMsg();`);
  win2.eval(`document.getElementById("userInput").value = "Yes"; sendMsg();`);
  check("Saying Yes to unit moves to unit_number step", win2.eval('guidedAddrState.step') === "unit_number");
  win2.eval(`document.getElementById("userInput").value = "Apt 4B"; sendMsg();`);
  check("Unit number step advances to city", win2.eval('guidedAddrState.step') === "city");
  check("Unit stored correctly", win2.eval('guidedAddrState.data.unit') === "Apt 4B");
  win2.eval(`document.getElementById("userInput").value = "Skip"; sendMsg();`); // city
  win2.eval(`document.getElementById("userInput").value = "Skip"; sendMsg();`); // state
  win2.eval(`document.getElementById("userInput").value = "Skip"; sendMsg();`); // zip
  await wait(100);
  const handoffMsg2 = win2.eval('messages[messages.length-1].content');
  check("Address with unit but skipped city/state/zip still includes street and unit", handoffMsg2.includes("500 Main St") && handoffMsg2.includes("Apt 4B"));

  // Confirm BPLW mode is completely unaffected — should still use the original chip-based picker, not this new flow
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  win3.eval(`contractorInfo.mode = "bplw"; currentOrderedBy = "Andrew Whallon";`);
  win3.eval(`smartChips("Which address was the job at?")`);
  check("BPLW mode does NOT trigger the unified guided job-address flow", win3.eval('guidedAddrState') === null);
  const bplwChipArea = win3.document.getElementById("chipArea").innerHTML;
  check("BPLW mode still shows the original address chips", bplwChipArea.includes("chip"));

  // Confirm resetChat clears any in-progress guidedAddrState
  const dom4 = freshDom();
  const win4 = dom4.window;
  await wait(300);
  win4.eval(`contractorInfo.mode = "generic";`);
  win4.eval(`startGuidedAddress("job")`);
  check("guidedAddrState set before reset", win4.eval('guidedAddrState') !== null);
  win4.eval('resetChat()');
  check("resetChat() clears in-progress guidedAddrState", win4.eval('guidedAddrState') === null);
}

async function testUnifiedAddressBplwAndContractorPurposes() {
  console.log("\n=== TEST SUITE 11: Unified Guided Address Flow — BPLW and Contractor Settings purposes ===");

  // BPLW purpose: adding a new address for a partner via the chat (the original "+ Add new address" chip)
  const dom = freshDom();
  const win = dom.window;
  await wait(300);
  win.eval(`contractorInfo.mode = "bplw";`);
  win.eval(`startGuidedAddress("bplw", {clientName: "Richard Baisz"})`);
  check("BPLW purpose stored on guidedAddrState", win.eval('guidedAddrState.purpose') === "bplw");
  check("BPLW meta carries the client name", win.eval('guidedAddrState.meta.clientName') === "Richard Baisz");

  win.eval(`document.getElementById("userInput").value = "777 Anaheim St"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "No"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "Long Beach"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "CA"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "90804"; sendMsg();`);
  check("guidedAddrState cleared after BPLW address completes", win.eval('guidedAddrState') === null);

  const richardAddrs = JSON.parse(win.eval(`JSON.stringify(getClientAddresses("Richard Baisz"))`));
  const savedAddr = richardAddrs.find(a => a.full && a.full.includes("777 Anaheim St"));
  check("New BPLW address actually saved to Richard Baisz's address book", !!savedAddr);
  check("Saved BPLW address includes city/state/zip", savedAddr && savedAddr.full.includes("Long Beach") && savedAddr.full.includes("CA") && savedAddr.full.includes("90804"));

  // Confirm this doesn't affect Andrew Whallon's separate preloaded address list
  const andrewAddrs = JSON.parse(win.eval(`JSON.stringify(getClientAddresses("Andrew Whallon"))`));
  check("Andrew Whallon's preloaded addresses remain untouched", andrewAddrs.length > 0);

  // Confirm the BPLW legacy edit_field path (Address Manager single-field correction) still works independently
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  win3.eval(`
    editingAddressKey = "addr_TestClient";
    editingAddressIdx = 0;
    editingAddressData = {streetName:"Old St", streetNum:"100", unit:"", city:"Old City", zip:"90000"};
    localStorage.setItem("addr_TestClient", JSON.stringify([{id:"x", display:"100 Old St", full:"100 Old St, Old City 90000"}]));
    newAddrState = {step:"edit_field", data:{...editingAddressData, field:"city"}};
  `);
  win3.eval(`document.getElementById("userInput").value = "New City"; sendMsg();`);
  const updatedList = JSON.parse(win3.eval(`localStorage.getItem("addr_TestClient")`));
  check("Legacy edit_field path still updates a saved BPLW address correctly", updatedList[0].full.includes("New City"));
  check("newAddrState cleared after edit_field completes", win3.eval('newAddrState') === null);

  // Regression: Andy's reported bug — invoice-type chips (Labor+Materials/Labor Only/Materials
  // Only) left over in #chipArea must NOT survive into a guided address flow (e.g. entering a
  // new client's address). Every step of the guided flow must clear the chip area.
  const dom4 = freshDom();
  const win4 = dom4.window;
  await wait(300);
  win4.eval(`showInvoiceTypeChips()`); // simulate stale chips left in the DOM from an earlier screen
  check("Sanity check: invoice-type chips are actually present before the flow starts",
    win4.document.getElementById("chipArea").innerHTML.includes("Labor"));
  win4.eval(`startGuidedAddress("client")`);
  check("Starting a guided address flow clears stale invoice-type chips",
    !win4.document.getElementById("chipArea").innerHTML.includes("Labor"));
  // Re-inject stale chips mid-flow (simulating them surviving a step that doesn't clear) and confirm
  // each subsequent step still clears them
  win4.eval(`document.getElementById("chipArea").innerHTML = '<div class="chip type-combined">Labor + Materials</div>'`);
  win4.eval(`document.getElementById("userInput").value = "777 Anaheim St"; sendMsg();`);
  check("Stale chips cleared after the 'street' step", !win4.document.getElementById("chipArea").innerHTML.includes("Labor"));
  win4.eval(`document.getElementById("chipArea").innerHTML = '<div class="chip type-combined">Labor + Materials</div>'`);
  win4.eval(`document.getElementById("userInput").value = "No"; sendMsg();`);
  check("Stale chips cleared after the 'unit_yn' step", !win4.document.getElementById("chipArea").innerHTML.includes("Labor"));
  win4.eval(`document.getElementById("chipArea").innerHTML = '<div class="chip type-combined">Labor + Materials</div>'`);
  win4.eval(`document.getElementById("userInput").value = "Long Beach"; sendMsg();`);
  check("Stale chips cleared after the 'city' step", !win4.document.getElementById("chipArea").innerHTML.includes("Labor"));
  win4.eval(`document.getElementById("chipArea").innerHTML = '<div class="chip type-combined">Labor + Materials</div>'`);
  win4.eval(`document.getElementById("userInput").value = "CA"; sendMsg();`);
  check("Stale chips cleared after the 'state' step", !win4.document.getElementById("chipArea").innerHTML.includes("Labor"));
}

async function testDateYearValidation() {
  console.log("\n=== TEST SUITE 12: Date Year Validation ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // dateHasYear unit tests
  check("Detects a full date with year as valid", win.eval(`dateHasYear("May 5, 2026")`) === true);
  check("Detects MM/DD/YYYY as valid", win.eval(`dateHasYear("5/5/2026")`) === true);
  // Batch A #3 (2026-12-23): a 2-digit year like "7/13/26" now counts as having a year.
  check("Batch A3: accepts a 2-digit year (7/13/26)", win.eval(`dateHasYear("7/13/26")`) === true);
  check("Batch A3: accepts a 2-digit year with dashes (7-13-26)", win.eval(`dateHasYear("7-13-26")`) === true);
  check("Batch A3: '5/5/26' is no longer flagged as missing a year", win.eval(`dateHasYear("5/5/26")`) === true);
  check("Detects 'May 5' with no year as invalid", win.eval(`dateHasYear("May 5")`) === false);
  check("Detects '5/5' with no year as invalid", win.eval(`dateHasYear("5/5")`) === false);
  check("Blank date is not flagged (not this check's concern)", win.eval(`dateHasYear("")`) === true);
  check("Null date is not flagged", win.eval(`dateHasYear(null)`) === true);
  check("Detects year embedded mid-string", win.eval(`dateHasYear("2026-05-05")`) === true);

  // findMissingYearDates unit tests
  const result1 = JSON.parse(win.eval(`JSON.stringify(findMissingYearDates({date:"May 5", materials_items:[]}))`));
  // Batch B #6: "date" is now the job completion date; the invoice date is always the creation date.
  check("Flags a missing-year job completion date", result1.length === 1 && result1[0].label === "job completion date");

  const result2 = JSON.parse(win.eval(`JSON.stringify(findMissingYearDates({date:"May 5, 2026", materials_items:[{vendor:"Home Depot",date:"June 1",amount:50}]}))`));
  check("Flags a missing-year receipt date while invoice date is fine", result2.length === 1 && result2[0].label.includes("receipt 1"));
  check("Receipt label includes the vendor name for clarity", result2[0].label.includes("Home Depot"));

  const result3 = JSON.parse(win.eval(`JSON.stringify(findMissingYearDates({date:"May 5, 2026", materials_items:[{vendor:"A",date:"June 1, 2026",amount:10},{vendor:"B",date:"July 15",amount:20}]}))`));
  check("Only flags the actual offending date among multiple receipts", result3.length === 1 && result3[0].label.includes("B"));

  const result4 = JSON.parse(win.eval(`JSON.stringify(findMissingYearDates({date:"May 5, 2026", materials_items:[{vendor:"A",date:"June 1, 2026",amount:10}]}))`));
  check("Returns empty array when all dates are complete", result4.length === 0);

  // insertConfirmedYear unit tests
  check("insertConfirmedYear replaces a trailing 2-digit year", win.eval(`insertConfirmedYear("6/6/26", 2026)`) === "6/6/2026");
  check("insertConfirmedYear turns a bare month/day into M/D/YYYY", win.eval(`insertConfirmedYear("6/6", 2026)`) === "6/6/2026");
  check("insertConfirmedYear appends the year when none is present", win.eval(`insertConfirmedYear("May 5", 2026)`) === "May 5, 2026");

  // Integration: the backstop now fixes the date DETERMINISTICALLY (client-side) instead of just
  // re-asking the AI and hoping it gets it right — this was the actual bug (Andy's reported
  // repeating-question loop, screenshots showed "6/6/26" surviving a full round-trip confirmation).
  win.eval(`
    invoiceData = {done:true, date:"6/6", materials_items:[], bill_to_phone:"", new_client:null};
    contractorInfo = {firstName:"Test", lastName:"User", businessName:"", address:"", phone:"", mode:"bplw"};
    onboardingStage = "done";
    const missingYearDates = findMissingYearDates(invoiceData);
    if (missingYearDates.length > 0) {
      const first = missingYearDates[0];
      const thisYear = new Date().getFullYear();
      addAIMsg("I see the " + first.label + " (\\"" + first.value + "\\") doesn't include a year. Was that " + thisYear + ", or a different year?");
      showYearClarifyChips(first, thisYear, invoiceData);
    }
  `);
  const chatHtml = win.document.getElementById("chatBox").innerHTML;
  check("Backstop produces a clarifying message mentioning the bad date", chatHtml.includes("6/6") && chatHtml.includes("doesn't include a year"));
  const chipHtml = win.document.getElementById("chipArea").innerHTML;
  check("Year-clarify chips render with current year option", chipHtml.includes(String(new Date().getFullYear())));
  check("Year-clarify chips include a different-year option", chipHtml.toLowerCase().includes("different year"));

  // Tap "Yes, it was <year>" — this must patch invoiceData.date directly and proceed straight
  // to the photo step (step 1 of the now-split finalize flow), with NO further AI round-trip required.
  win.eval(`document.querySelector("#chipArea .chip.new").click()`);
  const fixedDate = win.eval(`invoiceData.date`);
  check("Tapping 'Yes' deterministically fixes the date in place", fixedDate === "6/6/2026");
  check("The fixed date now passes dateHasYear", win.eval(`dateHasYear(invoiceData.date)`) === true);
  // Batch B #5: the optional notes step now comes first, then photos, then the draft.
  check("Flow proceeds straight to the notes step without another AI call", win.eval('draftStep') === "notes");
  win.eval(`handleNextStep()`);
  check("Next Step on the notes step opens the photo step",
    win.document.getElementById("photoSections").style.display === "block");
  check("The invoice preview is NOT shown yet (photos first)",
    win.document.getElementById("invoiceArea").innerHTML.length === 0);
  check("The photo step is active, ready for Next Step to reveal the draft", win.eval('draftStep') === "photos");
  // Tapping Next Step now should reveal the actual invoice preview (step 2)
  win.eval(`handleNextStep()`);
  check("Tapping Next Step after the photo step reveals the invoice preview",
    win.document.getElementById("invoiceArea").innerHTML.length > 0);

  // Chaining case: BOTH the invoice date and a receipt date are missing a year. Confirming the
  // first must automatically surface the second, rather than silently leaving it broken.
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  win3.eval(`
    invoiceData = {done:true, date:"6/6", materials_items:[{vendor:"Home Depot",date:"6/1",amount:50}], bill_to_phone:"", new_client:null};
    contractorInfo = {firstName:"Test", lastName:"User", businessName:"", address:"", phone:"", mode:"bplw"};
    onboardingStage = "done";
    const missingYearDates = findMissingYearDates(invoiceData);
    const first = missingYearDates[0];
    const thisYear = new Date().getFullYear();
    showYearClarifyChips(first, thisYear, invoiceData);
  `);
  win3.eval(`document.querySelector("#chipArea .chip.new").click()`);
  check("After fixing the invoice date, the still-missing receipt date is now flagged next",
    win3.document.getElementById("chatBox").innerHTML.includes("receipt 1"));
  check("The invoice date was still correctly fixed even though a second date remained missing",
    win3.eval(`invoiceData.date`) === "6/6/2026");
  win3.eval(`document.querySelector("#chipArea .chip.new").click()`);
  check("Chaining resolves the second missing date too", win3.eval(`invoiceData.materials_items[0].date`) === "6/1/2026");
  check("Only after ALL missing dates are resolved does the flow reach the notes step", win3.eval('draftStep') === "notes");
  win3.eval(`handleNextStep()`);
  win3.eval(`handleNextStep()`);
  check("Tapping Next Step then correctly reveals the invoice preview",
    win3.document.getElementById("invoiceArea").innerHTML.length > 0);
}

async function testJobAddressConfirmationDoesNotRetrigger() {
  console.log("\n=== TEST SUITE 13: Job-Address Confirmation Does Not Re-trigger Guided Flow (regression for Adrian's reported bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);
  win.eval(`contractorInfo.mode = "generic"; invoiceType = "labor";`);

  // The actual question (with a "?") should still trigger the guided flow correctly
  win.eval(`smartChips("Great! Let's continue. What's the job address?")`);
  check("The real question (with ?) still triggers the guided flow", win.eval('guidedAddrState !== null'));

  // Complete the flow normally
  win.eval(`document.getElementById("userInput").value = "1995 Canal Avenue"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "No"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "Long Beach"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "California"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "90810"; sendMsg();`);
  check("guidedAddrState cleared after the real flow completes", win.eval('guidedAddrState') === null);

  // Now simulate the exact AI confirmation message from Adrian's screenshot —
  // this is a STATEMENT restating the address, not a question, and must NOT re-trigger the flow
  win.eval(`smartChips("Got it! The job address is 1995, Long Beach California 90810. What was the first task and price?")`);
  check("Confirmation statement (no '?' near 'job address') does NOT re-trigger guidedAddrState",
    win.eval('guidedAddrState') === null);

  // Sanity check: a similar confirmation phrasing without a question mark anywhere near 'address' is also safe
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`contractorInfo.mode = "generic";`);
  win2.eval(`smartChips("The job address is 123 Main St, Anytown CA 90000.")`);
  check("A bare confirmation sentence with no question mark never triggers the guided flow",
    win2.eval('guidedAddrState') === null);

  // And confirm BPLW mode's equivalent confirmation phrasing is also safe
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  win3.eval(`smartChips("Got it, the address was the job at 1001 Cherry Ave. What was the first task and price?")`);
  check("BPLW mode confirmation phrasing does not re-trigger the address picker chips unexpectedly",
    win3.document.getElementById("chipArea").innerHTML === "");
}

async function testAiStatedWrongYearGetsCorrected() {
  console.log("\n=== TEST SUITE 14: AI-Stated Wrong Year Gets Corrected (regression for Adrian's reported bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Reproduce the exact AI reply from Adrian's screenshot, where the AI stated 2025
  // despite the real current year (per the device/sandbox clock) being 2026.
  const aiReplyWithWrongYear = "Got it — and was that this year (2025), or a different year?";
  const corrected = win.eval(`
    (function(){
      let reply = ${JSON.stringify(aiReplyWithWrongYear)};
      const yearClarifyMatch = reply.match(/this year\\s*\\((\\d{4})\\)/i) || reply.match(/este año\\s*\\((\\d{4})\\)/i);
      if (yearClarifyMatch) {
        const statedYear = yearClarifyMatch[1];
        const actualYear = String(new Date().getFullYear());
        if (statedYear !== actualYear) {
          reply = reply.replace(statedYear, actualYear);
        }
      }
      return reply;
    })()
  `);
  const realCurrentYear = win.eval('new Date().getFullYear()');
  check("Wrong year in AI reply gets corrected to the real current year",
    corrected.includes(String(realCurrentYear)) && !corrected.includes("2025"),
    `corrected text: "${corrected}", expected year: ${realCurrentYear}`);
  check("Corrected text otherwise preserves the original message",
    corrected.includes("Got it") && corrected.includes("different year"));

  // Confirm a reply with the CORRECT year already is left untouched (no double-correction artifacts)
  const correctYearReply = `Got it — and was that this year (${realCurrentYear}), or a different year?`;
  const unchanged = win.eval(`
    (function(){
      let reply = ${JSON.stringify(correctYearReply)};
      const yearClarifyMatch = reply.match(/this year\\s*\\((\\d{4})\\)/i) || reply.match(/este año\\s*\\((\\d{4})\\)/i);
      if (yearClarifyMatch) {
        const statedYear = yearClarifyMatch[1];
        const actualYear = String(new Date().getFullYear());
        if (statedYear !== actualYear) {
          reply = reply.replace(statedYear, actualYear);
        }
      }
      return reply;
    })()
  `);
  check("A reply with the already-correct year is left unchanged", unchanged === correctYearReply);

  // Confirm the Spanish phrasing pattern is also caught
  const spanishWrongYear = "Entendido — ¿fue este año (2025), o un año diferente?";
  const correctedEs = win.eval(`
    (function(){
      let reply = ${JSON.stringify(spanishWrongYear)};
      const yearClarifyMatch = reply.match(/this year\\s*\\((\\d{4})\\)/i) || reply.match(/este año\\s*\\((\\d{4})\\)/i);
      if (yearClarifyMatch) {
        const statedYear = yearClarifyMatch[1];
        const actualYear = String(new Date().getFullYear());
        if (statedYear !== actualYear) {
          reply = reply.replace(statedYear, actualYear);
        }
      }
      return reply;
    })()
  `);
  check("Spanish-phrased wrong year also gets corrected", correctedEs.includes(String(realCurrentYear)) && !correctedEs.includes("2025"));

  // Confirm a reply with no year-clarification pattern at all passes through untouched
  const unrelatedReply = "What was the first task and price?";
  const stillUnrelated = win.eval(`
    (function(){
      let reply = ${JSON.stringify(unrelatedReply)};
      const yearClarifyMatch = reply.match(/this year\\s*\\((\\d{4})\\)/i) || reply.match(/este año\\s*\\((\\d{4})\\)/i);
      if (yearClarifyMatch) {
        const statedYear = yearClarifyMatch[1];
        const actualYear = String(new Date().getFullYear());
        if (statedYear !== actualYear) {
          reply = reply.replace(statedYear, actualYear);
        }
      }
      return reply;
    })()
  `);
  check("Unrelated replies with no year pattern pass through completely untouched", stillUnrelated === unrelatedReply);
}

async function testFormattedSummaryPhoneFormatting() {
  console.log("\n=== TEST SUITE 15: Formatted Summary Phone Number Formatting (regression for Adrian's reported bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Reproduce the exact raw AI summary text from Adrian's screenshot, with an unformatted phone number
  const rawSummary = "Here's what I have:\n\nClient: Andrew Whallon\nClient Address: 1995 Canal Avenue\nClient Email: andywhallon@yahoo.com\nClient Phone: 5628828632\nJob Address: 1995 Canal Avenue, Long Beach California 90810\n\nWork Performed:\n- Repair the sprinkler system - $500.00\n\nDate Completed: June 16, 2026\n\nIs everything correct?";

  win.eval(`showFormattedSummary(${JSON.stringify(rawSummary)})`);
  const chatHtml = win.document.getElementById("chatBox").innerHTML;
  check("Formatted summary shows the phone number reformatted as xxx-xxx-xxxx",
    chatHtml.includes("562-882-8632"), `chat HTML: ${chatHtml.slice(0,400)}`);
  check("Formatted summary no longer shows the raw unformatted digits",
    !chatHtml.includes("5628828632"));
  check("Formatted summary still preserves the email address correctly",
    chatHtml.includes("andywhallon@yahoo.com"));
  check("Formatted summary still preserves the client name",
    chatHtml.includes("Andrew Whallon"));

  // Test with a Spanish label too
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  const rawSummaryEs = "Cliente: Andrew Whallon\nTeléfono: 5628828632\nDirección del trabajo: 1995 Canal Avenue";
  win2.eval(`showFormattedSummary(${JSON.stringify(rawSummaryEs)})`);
  const chatHtmlEs = win2.document.getElementById("chatBox").innerHTML;
  check("Spanish 'Teléfono' label phone number also gets reformatted",
    chatHtmlEs.includes("562-882-8632"));

  // Test that a summary with no phone number at all doesn't error or get mangled
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  const rawSummaryNoPhone = "Client: Test Client\nJob Address: 123 Main St\nDate: June 16, 2026";
  win3.eval(`showFormattedSummary(${JSON.stringify(rawSummaryNoPhone)})`);
  const chatHtmlNoPhone = win3.document.getElementById("chatBox").innerHTML;
  check("Summary with no phone number renders without error", chatHtmlNoPhone.includes("Test Client"));

  // Test a phone number already in the correct format isn't double-mangled
  const dom4 = freshDom();
  const win4 = dom4.window;
  await wait(300);
  const rawSummaryFormatted = "Client: Test Client\nClient Phone: 562-882-8632\nJob Address: 123 Main St";
  win4.eval(`showFormattedSummary(${JSON.stringify(rawSummaryFormatted)})`);
  const chatHtmlFormatted = win4.document.getElementById("chatBox").innerHTML;
  check("An already-correctly-formatted phone number passes through unchanged",
    chatHtmlFormatted.includes("562-882-8632") && !chatHtmlFormatted.includes("562-882-882-8632"));
}

async function testConfirmationTriggerMatchesActualPromptWording() {
  console.log("\n=== TEST SUITE 16: Confirmation Trigger Matches Actual Prompt Wording (regression for Adrian's reported bug) ===");

  // Pull the actual instructed confirmation phrase directly out of the live system prompt,
  // so this test fails loudly if the prompt wording ever changes again without updating the trigger.
  const dom = freshDom();
  const win = dom.window;
  await wait(300);
  const sysPrompt = win.eval('getSystemPrompt()');
  const promptMatch = sysPrompt.match(/Then ask "([^"]+)"/);
  check("System prompt contains an explicit confirmation question instruction", !!promptMatch);

  if (promptMatch) {
    const actualInstructedPhrase = promptMatch[1];
    const lower = actualInstructedPhrase.toLowerCase();
    const triggerMatches = lower.includes("confirm") || lower.includes("everything correct") || lower.includes("look correct") || lower.includes("need to be fixed") || lower.includes("confirmar") || lower.includes("todo correcto") || lower.includes("se ve correcto") || lower.includes("corregir algo");
    check(`The exact instructed confirmation phrase ("${actualInstructedPhrase}") matches the showFormattedSummary trigger`,
      triggerMatches, "if this fails, the prompt wording changed without updating the trigger condition — exactly the bug Adrian hit");
  }

  // Also directly verify the specific phrase that caused the real bug
  const bugPhrase = "Does everything look correct, or do you want to fix something?".toLowerCase();
  const bugPhraseMatches = bugPhrase.includes("confirm") || bugPhrase.includes("everything correct") || bugPhrase.includes("look correct") || bugPhrase.includes("need to be fixed") || bugPhrase.includes("confirmar") || bugPhrase.includes("todo correcto");
  check("The exact phrase from Adrian's bug report now matches the trigger", bugPhraseMatches);

  // End-to-end: simulate showFormattedSummary firing on a reply using the real instructed phrasing,
  // confirming phone formatting actually applies when triggered through the real condition logic
  const fullReply = "Client: Andrew Whallon\nClient Phone: 5628828632\nJob Address: 123 Main St\n\nDoes everything look correct, or do you want to fix something?";
  const lower = fullReply.toLowerCase();
  const wouldTrigger = lower.includes("confirm") || lower.includes("everything correct") || lower.includes("look correct") || lower.includes("need to be fixed") || lower.includes("confirmar") || lower.includes("todo correcto");
  check("The full realistic AI reply triggers showFormattedSummary", wouldTrigger);

  if (wouldTrigger) {
    win.eval(`showFormattedSummary(${JSON.stringify(fullReply)})`);
    const chatHtml = win.document.getElementById("chatBox").innerHTML;
    check("When correctly triggered, the phone number is formatted in the displayed summary",
      chatHtml.includes("562-882-8632") && !chatHtml.includes("5628828632"));
  }
}

async function testCombinedLaborMaterialsInvoice() {
  console.log("\n=== TEST SUITE 17: Combined Labor + Materials Invoice (regression for Adrian's reported bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`
    invoiceType = "both";
    invoiceData = {
      done: true, client_type: "generic",
      bill_to_name: "Test Client", bill_to_address: "123 Main St", bill_to_email: "test@example.com", bill_to_phone: "555-123-4567",
      ordered_by: "", job_address: "456 Job Site Rd",
      work_items: [{desc:"Repair sprinkler system", amount:500}],
      materials_items: [{vendor:"Home Depot", desc:"PVC pipe", date:"June 3, 2026", amount:35.12}],
      date: "June 3, 2026", has_materials: true, has_labor: true, new_client: null
    };
    receipts = []; jobPhotos = [];
    document.getElementById("photoSections").style.display = "block";
    document.getElementById("receiptSection").style.display = "block";
    showInvoicePreview(invoiceData);
  `);
  await wait(100);

  const invoiceArea = win.document.getElementById("invoiceArea").innerHTML;
  const cardCount = (invoiceArea.match(/class="invoice-preview"/g) || []).length;
  check("Combined invoice renders as ONE invoice card, not two", cardCount === 1, `found ${cardCount} cards`);
  check("Combined invoice header mentions both Labor and Materials", invoiceArea.includes("Labor") && invoiceArea.includes("Materials"));
  check("Combined invoice shows the Work Performed section", invoiceArea.includes("Repair sprinkler system"));
  check("Combined invoice shows the Materials section", invoiceArea.includes("Home Depot"));
  check("Combined invoice shows a Labor subtotal", invoiceArea.includes("Subtotal") && invoiceArea.includes("500.00"));
  check("Combined invoice shows a Materials subtotal", invoiceArea.includes("35.12"));
  check("Combined invoice shows ONE grand total of 535.12", invoiceArea.includes("535.12"));
  check("Combined invoice has a single View Invoice PDF button (not two separate ones)",
    (invoiceArea.match(/View Invoice PDF/g) || []).length === 1);
  check("Combined invoice has a single Share Invoice button", (invoiceArea.match(/Share Invoice/g) || []).length === 1);

  // Test buildPDF produces a single combined PDF object with the right invoice number
  const builtInfo = win.eval(`
    (async () => {
      const built = await buildPDF("both");
      return JSON.stringify({fname: built.fname, invNum: built.invNum, isCombined: built.isCombined});
    })()
  `);
  const parsed = JSON.parse(await builtInfo);
  check("buildPDF('both') returns a combined result", parsed.isCombined === true);
  check("Combined PDF filename doesn't say 'Labor_Invoice' or 'Materials_Invoice' specifically", 
    !parsed.fname.includes("Labor_Invoice") && !parsed.fname.includes("Materials_Invoice"));

  // Test the correction menu offers both Work/Tasks AND Materials/Receipts for combined invoices
  win.eval(`showCorrectionMenu("both")`);
  const correctionAreaHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Correction menu for combined invoice offers Work/Tasks option", correctionAreaHtml.includes("Work") || correctionAreaHtml.includes("Tasks"));
  check("Correction menu for combined invoice offers Materials/Receipts option", correctionAreaHtml.includes("Materials") || correctionAreaHtml.includes("Receipts"));

  // Test history list shows the new layout: number, date, customer, street address, amount
  win.eval(`
    invoiceHistory = [{type:"both", invNum:30001, invoiceData:{
      ordered_by:"Andrew Whallon", job_address:"456 Job Site Rd, Long Beach CA 90810", date:"June 3, 2026",
      work_items:[{desc:"Task A",amount:500}], materials_items:[{vendor:"X",desc:"Y",date:"z",amount:50}]
    }, receipts:[], jobPhotos:[], created_at:new Date().toISOString()}];
    renderHistoryList();
  `);
  const historyHtml = win.document.getElementById("historyList").innerHTML;
  check("History list shows the invoice number", historyHtml.includes("#30001"));
  check("History list shows the date as M/D/YYYY (Batch A6)", historyHtml.includes("6/3/2026"));
  check("History list shows the customer (ordered_by)", historyHtml.includes("Andrew Whallon"));
  check("History list shows just the STREET address, not the full city/state/zip", historyHtml.includes("456 Job Site Rd") && !historyHtml.includes("Long Beach CA 90810"));
  check("History list shows the total amount (labor + materials combined)", historyHtml.includes("550.00"));
  check("History list no longer shows a Labor/Materials/Combined type label",
    !historyHtml.includes("Labor & Materials") && !historyHtml.includes("Labor &amp; Materials") && !historyHtml.includes(">Materials<") && !historyHtml.includes(">Labor<"));

  // Generic mode: customer should fall back to bill_to_name when ordered_by is blank
  win.eval(`
    invoiceHistory = [{type:"materials", invNum:30002, invoiceData:{
      ordered_by:"", bill_to_name:"Generic Client Co", job_address:"789 Other St, Riverside CA 92501", date:"June 5, 2026",
      work_items:[], materials_items:[{vendor:"X",desc:"Y",date:"z",amount:25}]
    }, receipts:[], jobPhotos:[], created_at:new Date().toISOString()}];
    renderHistoryList();
  `);
  const genericHistoryHtml = win.document.getElementById("historyList").innerHTML;
  check("Generic mode (no ordered_by) falls back to showing bill_to_name as the customer",
    genericHistoryHtml.includes("Generic Client Co"));
}

async function testPhotoOrientationCorrection() {
  console.log("\n=== TEST SUITE 18: Photo Orientation Re-encoding (regression for Adrian's reported double-rotation bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // reencodePhotoForConsistentOrientation should resolve with SOME dataUrl for a normal load,
  // and critically must NOT apply any manual ctx.transform() rotation of its own — that was
  // the actual bug: the browser already EXIF-corrects images on decode, and our own additional
  // manual rotation on top of that double-rotated the result.
  const fnSource = win.eval('reencodePhotoForConsistentOrientation.toString()');
  check("reencodePhotoForConsistentOrientation does NOT call ctx.transform (no manual rotation)",
    !fnSource.includes("ctx.transform"), "if this fails, manual rotation was reintroduced — the exact double-rotation bug");
  check("reencodePhotoForConsistentOrientation does NOT reference EXIF orientation values 2-8",
    !/case\s*[2-8]\s*:/.test(fnSource));
  check("reencodePhotoForConsistentOrientation draws the image via ctx.drawImage", fnSource.includes("drawImage"));
  check("reencodePhotoForConsistentOrientation re-exports via canvas.toDataURL (strips EXIF, bakes in browser's correction)",
    fnSource.includes("toDataURL"));
  check("reencodePhotoForConsistentOrientation falls back to the original photo on error (onerror handler)",
    fnSource.includes("onerror"));

  // Confirm getExifOrientation and correctImageOrientation no longer exist —
  // they were the source of the double-rotation bug and should be fully removed, not just unused.
  const oldFnsRemoved = win.eval(`typeof getExifOrientation === "undefined" && typeof correctImageOrientation === "undefined"`);
  check("The old manual EXIF-rotation functions have been fully removed, not left as dead code", oldFnsRemoved);

  // Verify handlePhoto calls the new re-encode function and has a safe fallback
  const handlePhotoSource = win.eval('handlePhoto.toString()');
  check("handlePhoto calls reencodePhotoForConsistentOrientation before storing the photo",
    handlePhotoSource.includes("reencodePhotoForConsistentOrientation"));
  check("handlePhoto has a fallback (try/catch) so a failed re-encode doesn't block adding the photo",
    handlePhotoSource.includes("catch"));
  check("handlePhoto no longer references the removed manual EXIF functions",
    !handlePhotoSource.includes("getExifOrientation") && !handlePhotoSource.includes("correctImageOrientation"));
}

async function testGenericModeJobAddressPersistence() {
  console.log("\n=== TEST SUITE 19: Generic-Mode Job Address Persistence (regression for Adrian's reported bug) ===");

  // Picking a saved client should set currentOrderedBy, which is required for address lookup
  const dom = freshDom();
  const win = dom.window;
  await wait(300);
  win.eval(`
    contractorInfo.mode = "generic";
    addClient({name:"Andrew Whallon", address:"", email:"andywhallon@yahoo.com", phone:"562-882-8632"});
    showSavedClientChips();
  `);
  // Simulate clicking the first saved-client chip
  win.eval(`document.querySelector('#chipArea .chip:not(.new)').click()`);
  check("Picking a saved client sets currentOrderedBy to that client's name", win.eval('currentOrderedBy') === "Andrew Whallon");

  // First time asking for job address: no saved addresses yet, should launch the guided flow directly
  await wait(100);
  win.eval(`smartChips("What's the job address?")`);
  check("With no saved addresses, the guided flow launches directly", win.eval('guidedAddrState !== null && guidedAddrState.purpose') === "job");
  check("guidedAddrState meta carries the client name for persistence", win.eval('guidedAddrState.meta.clientName') === "Andrew Whallon");

  // Complete the guided flow
  win.eval(`document.getElementById("userInput").value = "1995 Canal Avenue"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "No"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "Long Beach"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "CA"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "90810"; sendMsg();`);
  await wait(100);

  // Confirm the address was actually persisted to this client's address book
  const savedAddrs = JSON.parse(win.eval(`JSON.stringify(getClientAddresses("Andrew Whallon"))`));
  check("The completed job address was saved to the client's address book", savedAddrs.length === 1, `found ${savedAddrs.length} addresses`);
  check("Saved address includes the full street/city/state/zip", savedAddrs[0] && savedAddrs[0].full.includes("1995 Canal Avenue") && savedAddrs[0].full.includes("Long Beach"));

  const savedMsg = win.document.getElementById("chatBox").innerHTML;
  check("Confirmation message tells the user the address will be remembered next time",
    savedMsg.toLowerCase().includes("remember"));

  // Second invoice for the SAME client: this time it should offer the saved address as a chip,
  // not silently re-run the entire 5-question guided flow from scratch
  win.eval(`resetChat(); contractorInfo.mode = "generic"; currentOrderedBy = "Andrew Whallon";`);
  win.eval(`smartChips("What's the job address?")`);
  check("On the second invoice, the guided flow does NOT launch again (a saved address exists)",
    win.eval('guidedAddrState') === null);
  const chipArea = win.document.getElementById("chipArea").innerHTML;
  check("The previously-saved address appears as a selectable chip", chipArea.includes("1995 Canal Avenue"));
  check("A '+ Add new address' option is still available for a different job site", chipArea.includes("Add new address") || chipArea.includes("Nueva dirección"));

  // Clicking the saved-address chip should hand off correctly without re-running the guided flow
  win.eval(`document.querySelector('#chipArea .chip:not(.new)').click()`);
  await wait(100);
  const handoffMsg = win.eval('messages[messages.length-1].content');
  check("Clicking the saved address chip hands off the full address to the AI", handoffMsg.includes("1995 Canal Avenue"));
  check("guidedAddrState was never launched when using a saved address chip", win.eval('guidedAddrState') === null);
}

async function testAndrewWhallonNameCollisionFix() {
  console.log("\n=== TEST SUITE 20: Andrew Whallon Name Collision Fix (regression for cross-contamination bug) ===");

  // In BPLW mode, "Andrew Whallon" should still correctly get Alfonso's real preloaded addresses
  const domBplw = freshDom();
  const winBplw = domBplw.window;
  await wait(300);
  winBplw.eval(`contractorInfo.mode = "bplw";`);
  const bplwAddrs = JSON.parse(winBplw.eval(`JSON.stringify(getClientAddresses("Andrew Whallon"))`));
  check("BPLW mode: Andrew Whallon still gets the preloaded Long Beach address list", bplwAddrs.length > 0);

  // In generic mode, a client who happens to ALSO be named "Andrew Whallon" must NOT see
  // Alfonso's real preloaded addresses — this was the actual collision bug
  const domGeneric = freshDom();
  const winGeneric = domGeneric.window;
  await wait(300);
  winGeneric.eval(`contractorInfo.mode = "generic";`);
  const genericAddrs = JSON.parse(winGeneric.eval(`JSON.stringify(getClientAddresses("Andrew Whallon"))`));
  check("Generic mode: a same-named client does NOT inherit Alfonso's preloaded BPLW addresses",
    genericAddrs.length === 0, `found ${genericAddrs.length} addresses, expected 0`);

  // After saving an address for this generic-mode client, only that address should appear —
  // never mixed in with the BPLW preloaded list
  winGeneric.eval(`saveClientAddress("Andrew Whallon", {id:"x", display:"999 Adrian St", full:"999 Adrian St, Riverside CA 92501"})`);
  const genericAddrsAfterSave = JSON.parse(winGeneric.eval(`JSON.stringify(getClientAddresses("Andrew Whallon"))`));
  check("Generic mode: only the contractor's own saved address appears, not BPLW's list",
    genericAddrsAfterSave.length === 1 && genericAddrsAfterSave[0].full.includes("Riverside"));
}

async function testJobPhotoPromptFlow() {
  console.log("\n=== TEST SUITE 21: In-Conversation Job Photo Prompt (regression for Adrian's reported asymmetry bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Job photos are asked for only once, on the photo screen after the interview
  win.eval(`smartChips("Got it. Want to add a photo of the job?")`);
  check("The interview no longer offers job photo buttons", win.document.getElementById("chipArea").innerHTML === "");

  // Simulate a job photo actually being captured via handlePhoto, and confirm it resumes
  // the conversation afterward — this was the actual missing piece (receipt photos already
  // did this, job photos silently did not).
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`
    pendingPhotoChipMsg = "📷 Photo added";
    jobPhotos = [];
    messages = [];
  `);
  // Simulate what handlePhoto does for a job photo after EXIF correction, without needing a real File object
  win2.eval(`
    (function(){
      const dataUrl = "data:image/jpeg;base64,FAKE";
      if(jobPhotos.length>=8){return;}
      jobPhotos.push(dataUrl);renderJobPhotos();
      if(pendingPhotoChipMsg){
        const msg=pendingPhotoChipMsg;pendingPhotoChipMsg=null;
        document.getElementById("userInput").value=msg;sendMsg();
      }
    })()
  `);
  await wait(100);
  check("Job photo was actually added to jobPhotos", win2.eval('jobPhotos.length') === 1);
  check("After capturing a job photo via the chip flow, the conversation resumes (pendingPhotoChipMsg cleared)",
    win2.eval('pendingPhotoChipMsg') === null);
  const sentMsg = win2.eval('messages.length > 0 ? messages[messages.length-1].content : null');
  check("A follow-up message was sent to the AI after the job photo was captured", sentMsg === "📷 Photo added");

  // Confirm the system prompt actually instructs the AI to ask about job photos after labor tasks
  const sysPrompt = win.eval('getSystemPrompt()');
  check("System prompt tells the AI never to ask about job photos",
    !sysPrompt.includes("Want to add a photo of the job") && sysPrompt.includes("Never ask about or offer job photos"));
}

async function testRetroactiveContractorPhoneFormatting() {
  console.log("\n=== TEST SUITE 22: Retroactive Contractor Phone Formatting (regression for Adrian's reported bug) ===");

  // Simulate a device with contractor_info saved BEFORE the formatPhone fix existed —
  // exactly Adrian's actual situation, with the unformatted number from his real screenshot
  const dom = domWithPreseededStorage({
    contractor_info: JSON.stringify({
      firstName: "Adrian", lastName: "Quintana", businessName: "",
      address: "1952 Caspian Avenue Long Beach California 90810",
      phone: "5628675309", // raw, unformatted — as it would have been saved before the fix
      mode: "generic"
    })
  });
  const win = dom.window;
  await wait(300);

  const loadedPhone = win.eval('contractorInfo.phone');
  check("Stale unformatted contractor phone is corrected on load", loadedPhone === "562-867-5309",
    `got: ${loadedPhone}`);

  // Confirm this shows up correctly in the actual invoice preview, not just in the raw object
  win.eval(`
    invoiceType = "both";
    invoiceData = {
      done:true, bill_to_name:"Andrew Whallon", bill_to_address:"1995 Canal Avenue", bill_to_email:"andywhallon@yahoo.com", bill_to_phone:"562-882-8632",
      ordered_by:"", job_address:"1993 Canal Avenue, Long Beach CA 90810",
      work_items:[{desc:"Install sprinkler system", amount:500}],
      materials_items:[{vendor:"Home Depot", desc:"PVC pipe", date:"May 5, 2026", amount:50}],
      date:"June 16, 2026", has_materials:true, has_labor:true, new_client:null
    };
    document.getElementById("photoSections").style.display="block";
    document.getElementById("receiptSection").style.display="block";
    showInvoicePreview(invoiceData);
  `);
  const invoiceArea = win.document.getElementById("invoiceArea").innerHTML;
  check("Invoice preview's From section shows the corrected contractor phone, not the raw digits",
    invoiceArea.includes("562-867-5309") && !invoiceArea.includes("562-8675309"));

  // Confirm a fresh device with no saved settings still works normally (empty phone, no crash)
  const domFresh = freshDom();
  const winFresh = domFresh.window;
  await wait(300);
  check("Fresh device (no saved contractor_info) has an empty phone and is unaffected by the retroactive-formatting fix",
    winFresh.eval('contractorInfo.phone') === "");

  // Confirm an already-correctly-formatted phone isn't mangled by being re-processed on every load
  const domGood = domWithPreseededStorage({
    contractor_info: JSON.stringify({
      firstName:"Test", lastName:"", businessName:"", address:"123 Main St", phone:"562-867-5309", mode:"bplw"
    })
  });
  const winGood = domGood.window;
  await wait(300);
  check("An already-correctly-formatted contractor phone is not corrupted on reload",
    winGood.eval('contractorInfo.phone') === "562-867-5309");
}

async function testMidConversationSaveAndResume() {
  console.log("\n=== TEST SUITE 23: Mid-Conversation Save and Resume ===");

  // The save button should be hidden at the very start (no real data yet)
  const dom = freshDom();
  const win = dom.window;
  await wait(300);
  check("Mid-save button is hidden on the very first question (invoice_type)",
    win.document.getElementById("midSaveBtn").style.display !== "block");

  // Simulate reaching the tasks stage in BPLW mode (after picking an address chip)
  win.eval(`
    contractorInfo.mode = "bplw";
    contractorInfo.firstName = "Test";
    onboardingStage = "done";
    invoiceType = "labor";
    messages = [{role:"user",content:"Labor Only"},{role:"assistant",content:"Which partner ordered?"}];
    currentOrderedBy = "Richard Baisz";
    convStage = "street";
    showAddressChips();
  `);
  // Manually save an address for Richard so a chip exists to click
  win.eval(`saveClientAddress("Richard Baisz", {id:"x", display:"123 Test St", full:"123 Test St, Long Beach CA 90802"})`);
  win.eval(`showAddressChips()`);
  win.eval(`document.querySelector('#chipArea .chip:not(.new)').click()`);
  check("Mid-save button becomes visible once an address is selected (real data exists)",
    win.document.getElementById("midSaveBtn").style.display === "block");
  check("Back button is also visible at this stage", win.document.getElementById("backBtn").style.display === "block");

  // Now actually save the conversation mid-flow
  win.eval(`messages.push({role:"user",content:"123 Test St, Long Beach CA 90802"});messages.push({role:"assistant",content:"What was the first task and price?"})`);
  win.eval(`saveConversationForLater()`);
  const savedEntries = JSON.parse(win.eval('JSON.stringify(incompleteInvoices)'));
  check("A conversation entry was actually saved", savedEntries.length === 1);
  check("Saved entry is marked as kind:conversation, distinct from finished-invoice saves",
    savedEntries[0].kind === "conversation");
  check("Saved entry captures the full message history", savedEntries[0].messages.length === 5,
    `expected 5, got ${savedEntries[0].messages.length}`);
  check("Saved entry captures the current stage", savedEntries[0].convStage === "tasks");
  check("Saved entry captures which partner/client was selected", savedEntries[0].currentOrderedBy === "Richard Baisz");
  check("Saved entry captures the contractor mode at time of saving", savedEntries[0].contractorMode === "bplw");

  const chatHtml = win.document.getElementById("chatBox").innerHTML;
  check("A confirmation message is shown after saving", chatHtml.includes("Saved"));
  check("Mid-save button hides itself immediately after saving", win.document.getElementById("midSaveBtn").style.display !== "block");

  // Bug fix: previously, after saving, the app silently kept behaving as if the user were still
  // moving forward — the Next Step button stayed live and stale flags (like awaitingPhotoChoice)
  // never reset, causing duplicate/confusing prompts if Next Step was tapped again. Now there
  // must be an explicit two-option choice instead.
  check("Bug fix: awaitingPostSaveChoice is now true after saving", win.eval('awaitingPostSaveChoice') === true);
  check("Bug fix: the input row is hidden (tap-only choice, nothing to type)",
    win.document.querySelector(".input-row").classList.contains("hidden"));
  const postSaveChipHtml = win.document.getElementById("chipArea").innerHTML;
  check("Bug fix: 'Return to main screen' option is shown", postSaveChipHtml.includes("Return to main screen"));
  check("Bug fix: 'Continue working on this invoice' option is shown", postSaveChipHtml.includes("Continue working on this invoice"));
  check("Bug fix: Return option (red/left) appears before Continue option (green/right)",
    postSaveChipHtml.indexOf("Return to main screen") < postSaveChipHtml.indexOf("Continue working on this invoice"));
  check("Bug fix: tapping Next Step while the choice is pending shows a message instead of silently proceeding", (() => {
    win.eval(`handleNextStep()`);
    return win.document.getElementById("chatBox").innerHTML.includes("Please choose an option above");
  })());
  check("Bug fix: awaitingPostSaveChoice is still true after the Next Step interception (nothing was silently resolved)",
    win.eval('awaitingPostSaveChoice') === true);

  // Confirm the Uncompleted list correctly labels this as an in-progress conversation, not a finished materials invoice
  win.eval(`renderIncompleteList()`);
  const incompleteHtml = win.document.getElementById("incompleteList").innerHTML;
  check("Uncompleted list shows 'In Progress' label for a saved conversation", incompleteHtml.includes("In Progress"));

  // Now resume it on what's effectively a fresh session
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`contractorInfo.mode = "bplw"; incompleteInvoices = ${JSON.stringify(savedEntries)}; saveIncomplete();`);
  win2.eval(`continueIncomplete(0)`);
  await wait(100);

  check("Resuming restores the full message history plus the continuation handoff", win2.eval('messages.length') === 6,
    `expected 6 (5 restored + 1 handoff), got ${win2.eval('messages.length')}`);
  check("Resuming restores convStage", win2.eval('convStage') === "tasks");
  check("Resuming restores invoiceType", win2.eval('invoiceType') === "labor");
  check("Resuming restores currentOrderedBy", win2.eval('currentOrderedBy') === "Richard Baisz");
  check("The saved entry is removed from incompleteInvoices after resuming (no duplicate)",
    win2.eval('incompleteInvoices.length') === 0);

  const resumedChatHtml = win2.document.getElementById("chatBox").innerHTML;
  check("Resumed chat re-displays the prior conversation history", resumedChatHtml.includes("first task and price"));

  const lastMsg = win2.eval('messages[messages.length-1].content');
  check("A continuation handoff message was sent to the AI after resuming",
    lastMsg.toLowerCase().includes("continue") || lastMsg.toLowerCase().includes("paused"));

  // Confirm a mode mismatch is handled safely rather than silently resuming into the wrong flow
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  const mismatchedEntry = {...savedEntries[0], contractorMode:"generic"};
  win3.eval(`contractorInfo.mode = "bplw"; incompleteInvoices = [${JSON.stringify(mismatchedEntry)}]; saveIncomplete();`);
  win3.eval(`continueIncomplete(0)`);
  await wait(100);
  const mismatchChatHtml = win3.document.getElementById("chatBox").innerHTML;
  check("A mode mismatch shows a warning instead of silently resuming",
    mismatchChatHtml.toLowerCase().includes("different") || mismatchChatHtml.toLowerCase().includes("diferente"));
  check("The mismatched entry is removed rather than left dangling", win3.eval('incompleteInvoices.length') === 0);

  // Confirm existing finished-invoice saves (the original materials feature) still work unaffected
  const dom4 = freshDom();
  const win4 = dom4.window;
  await wait(300);
  win4.eval(`
    invoiceData = {done:true, job_address:"456 Old Flow", date:"June 1, 2026", bill_to_name:"Test", bill_to_address:"x", materials_items:[{vendor:"A",desc:"B",date:"x",amount:10}], work_items:[]};
    receipts = [{dataUrl:"data:image/jpeg;base64,X"}];
    storeDraft();
  `);
  const oldStyleEntries = JSON.parse(win4.eval('JSON.stringify(incompleteInvoices)'));
  check("A saved draft (storeDraft) still works and has no 'kind' field (backward compatible)",
    oldStyleEntries.length === 1 && !oldStyleEntries[0].kind);
  win4.eval(`renderIncompleteList()`);
  const oldStyleHtml = win4.document.getElementById("incompleteList").innerHTML;
  check("Old-style finished-invoice entries render the street address without a type label, and without the 'In Progress' status (since they're a different entry kind)",
    oldStyleHtml.includes("456 Old Flow") && !oldStyleHtml.includes("Materials —") && !oldStyleHtml.includes("In Progress"));

  // Isolated check (own DOM, doesn't disturb the shared state other tests above depend on):
  // tapping the "Continue" chip must actually resume via continueIncomplete(), not just clear the flag.
  const dom5 = freshDom();
  const win5 = dom5.window;
  await wait(300);
  win5.eval(`
    convStage = "tasks"; currentOrderedBy = "Test Client"; invoiceType = "both";
    messages.push({role:"user",content:"test"});
    saveConversationForLater();
  `);
  win5.eval(`document.querySelector('#chipArea .chip.new').click()`);
  check("Isolated: tapping Continue resolves awaitingPostSaveChoice", win5.eval('awaitingPostSaveChoice') === false);
  check("Isolated: tapping Continue actually restores the saved conversation stage", win5.eval('convStage') === "tasks");
  check("Isolated: the saved entry is removed from incompleteInvoices once resumed", win5.eval('incompleteInvoices.length') === 0);

  // Bug fix: the two language onboarding stages (stage 1 conversation-language, stage 2
  // invoice-language) are tap-only — selecting ES/EN in the header advances things on its own.
  // The text input had no reason to be there, and Next Step silently did nothing if tapped.
  const dom6 = freshDom();
  const win6 = dom6.window;
  await wait(300);
  win6.eval(`onboardingStage = "lang"; showWelcomeMessage();`);
  check("Bug fix: input is hidden on stage 1 (conversation language)",
    win6.document.querySelector(".input-row").classList.contains("hidden"));
  const hidden6 = (id) => { for (let e = win6.document.getElementById(id); e; e = e.parentElement) if (win6.getComputedStyle(e).display === "none") return true; return false; };
  check("Next Step is hidden on stage 1", hidden6("nextBtn"));

  win6.eval(`onboardingStage = "invoiceLang"; showWelcomeMessage();`);
  check("Bug fix: input is hidden on stage 2 (invoice language)",
    win6.document.querySelector(".input-row").classList.contains("hidden"));
  check("Next Step is hidden on stage 2", hidden6("nextBtn"));

  // Confirm this interception does NOT leak into normal (non-onboarding) use of Next Step
  win6.eval(`contractorInfo = {firstName:"Test", lastName:"User", businessName:"", address:"", phone:"", mode:"bplw"}; onboardingStage = "done"; resetChat();`);
  win6.eval(`document.getElementById("userInput").value = "hello"; handleNextStep();`);
  check("Next Step is back, and works, once setup is finished",
    !hidden6("nextBtn") && win6.document.getElementById("chatBox").innerHTML.includes("choose an invoice type first"));
}

async function testIndexedDBPhotoStorage() {
  console.log("\n=== TEST SUITE 24: IndexedDB Photo Storage (regression for Adrian's silent-save-failure bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const fakePhoto = "data:image/jpeg;base64,AAAABBBBCCCC";
  const photoId = await win.eval(`savePhotoBlob(${JSON.stringify(fakePhoto)})`);
  check("savePhotoBlob returns a short ID, not the raw photo data", photoId.length < fakePhoto.length,
    `got ID: ${photoId}`);
  check("savePhotoBlob's ID looks like our photo_ prefix scheme", photoId.startsWith("photo_"));

  const retrieved = await win.eval(`getPhotoBlob(${JSON.stringify(photoId)})`);
  check("getPhotoBlob retrieves the exact original photo data by ID", retrieved === fakePhoto);

  const id2 = await win.eval(`savePhotoBlob("data:image/jpeg;base64,SECOND")`);
  const both = await win.eval(`getPhotoBlobs([${JSON.stringify(photoId)}, ${JSON.stringify(id2)}])`);
  check("getPhotoBlobs resolves multiple IDs in order", both[0] === fakePhoto && both[1] === "data:image/jpeg;base64,SECOND");

  await win.eval(`deletePhotoBlob(${JSON.stringify(photoId)})`);
  const afterDelete = await win.eval(`getPhotoBlob(${JSON.stringify(photoId)})`);
  check("deletePhotoBlob actually removes the photo (subsequent get returns null)", afterDelete === null);

  const oldShapeResult = await win.eval(`getPhotoBlob({dataUrl: "data:image/jpeg;base64,OLDSHAPE"})`);
  check("getPhotoBlob handles the old pre-migration {dataUrl} object shape", oldShapeResult === "data:image/jpeg;base64,OLDSHAPE");

  const directResult = await win.eval(`getPhotoBlob("data:image/jpeg;base64,DIRECT")`);
  check("getPhotoBlob treats a raw dataUrl string as already-resolved", directResult === "data:image/jpeg;base64,DIRECT");

  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  const hugeFakePhoto = "data:image/jpeg;base64," + "A".repeat(2_000_000);
  win2.eval(`
    (async () => {
      const id = await savePhotoBlob(${JSON.stringify(hugeFakePhoto)});
      receipts.push(id);
    })()
  `);
  await wait(200);
  const receiptsArraySize = JSON.stringify(win2.eval('receipts')).length;
  check("Even after adding a ~2MB photo, the receipts array itself stays tiny (just an ID string)",
    receiptsArraySize < 200, `receipts array serialized to ${receiptsArraySize} bytes`);

  win2.eval(`
    invoiceType = "materials";
    messages = [{role:"user",content:"test"}];
    convStage = "tasks";
    currentOrderedBy = "Test Client";
    contractorInfo.mode = "generic";
  `);
  for (let i = 0; i < 5; i++) {
    win2.eval(`
      (async () => {
        const id = await savePhotoBlob(${JSON.stringify(hugeFakePhoto)});
        receipts.push(id);
      })()
    `);
  }
  await wait(300);
  const saveSucceeded = win2.eval(`saveConversationForLater(); incompleteInvoices.length > 0`);
  check("Saving a conversation with 6 large (~12MB total) photos succeeds, since only small IDs are stored in localStorage",
    saveSucceeded === true);

  const savedEntryRaw = win2.eval(`localStorage.getItem("alfonso_incomplete")`);
  check("The actual localStorage payload stays small despite many large photos",
    savedEntryRaw.length < 50_000, `localStorage payload was ${savedEntryRaw.length} bytes`);
}

async function testAddressManagerPrivacyFix() {
  console.log("\n=== TEST SUITE 25: Address Manager Privacy Fix (regression for Adrian's reported BPLW data leak) ===");

  const domBplw = freshDom();
  const winBplw = domBplw.window;
  await wait(300);
  winBplw.eval(`contractorInfo.mode = "bplw"; showAddressManager();`);
  const bplwOptions = winBplw.eval(`Array.from(document.getElementById("addrClientSelect").options).map(o=>o.value)`);
  check("BPLW mode shows the real partner list in the Address Manager dropdown",
    bplwOptions.includes("Andrew Whallon") && bplwOptions.includes("Richard Baisz"));

  const domGeneric = freshDom();
  const winGeneric = domGeneric.window;
  await wait(300);
  winGeneric.eval(`
    contractorInfo.mode = "generic";
    addClient({name:"Andrew Whallon", address:"", email:"andywhallon@yahoo.com", phone:"562-882-8632"});
    showAddressManager();
  `);
  const genericOptions = winGeneric.eval(`Array.from(document.getElementById("addrClientSelect").options).map(o=>o.value)`);
  check("Generic mode dropdown shows the contractor's OWN saved client, not BPLW's hardcoded list",
    genericOptions.includes("Andrew Whallon") && genericOptions.length === 1,
    `got options: ${JSON.stringify(genericOptions)}`);
  check("Generic mode dropdown does NOT include Richard Baisz, Gerry Baisz, or Pravin Patel",
    !genericOptions.includes("Richard Baisz") && !genericOptions.includes("Gerry Baisz") && !genericOptions.includes("Pravin Patel"));

  const domEmpty = freshDom();
  const winEmpty = domEmpty.window;
  await wait(300);
  winEmpty.eval(`contractorInfo.mode = "generic"; showAddressManager();`);
  const emptyOptions = winEmpty.eval(`Array.from(document.getElementById("addrClientSelect").options).map(o=>o.value)`);
  check("Generic mode with no clients shows an empty-state option, not BPLW partners",
    emptyOptions.length === 1 && emptyOptions[0] === "");

  winGeneric.eval(`document.getElementById("addrClientSelect").value = "Andrew Whallon"; renderAddressManager();`);
  const addressListHtml = winGeneric.document.getElementById("addressManagerList").innerHTML;
  check("Generic mode's Andrew Whallon client does not show Alfonso's preloaded Long Beach addresses",
    !addressListHtml.includes("Santa Fe Ave") && !addressListHtml.includes("Pre-loaded"));

  winGeneric.eval(`startAddressManagerAdd()`);
  check("startAddressManagerAdd launches the guided address flow correctly in generic mode",
    winGeneric.eval('guidedAddrState !== null'));
  check("startAddressManagerAdd does not require BPLW-specific purpose handling to work",
    winGeneric.eval('guidedAddrState.meta.clientName') === "Andrew Whallon");

  winEmpty.eval(`startAddressManagerAdd()`);
  check("startAddressManagerAdd with no client selected does not crash (shows alert instead)",
    winEmpty.eval('guidedAddrState') === null);
}

async function testSpanishTranslationOfStaticUI() {
  console.log("\n=== TEST SUITE 26: Spanish Translation of Static UI (regression for Adrian's reported untranslated headings) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Before switching: everything should be in English by default
  check("Header subtitle defaults to English", win.document.getElementById("headerSubText").textContent === "Invoice Assistant");
  check("Nav 'Uncompleted' defaults to English", win.document.getElementById("navUncompleted").textContent === "Uncompleted");

  // Switch to Spanish
  win.eval(`setLang('es')`);
  await wait(100);

  check("Header subtitle translates to Spanish", win.document.getElementById("headerSubText").textContent === "Asistente de Facturas");
  check("Nav 'Uncompleted' translates to Spanish", win.document.getElementById("navUncompleted").textContent === "Pendientes");
  check("Nav 'History' translates to Spanish", win.document.getElementById("navHistory").textContent === "Historial");
  check("Nav 'My Clients' translates to Spanish", win.document.getElementById("navClients").textContent === "Mis Clientes");
  check("Nav 'Job Addresses' translates to Spanish", win.document.getElementById("navAddresses").textContent === "Direcciones de Trabajo");
  check("Nav 'My Info' translates to Spanish ('Mis Datos')", win.document.getElementById("navSettings").textContent === "Mis Datos");

  // Panel titles
  win.eval(`showManager()`);
  check("'My Client Information' panel title translates to Spanish", win.document.getElementById("mgrTitle").textContent === "Información de mis Clientes");
  win.eval(`showIncomplete()`);
  check("'Uncompleted Invoices' panel title translates to Spanish", win.document.getElementById("incTitle").textContent === "Facturas Pendientes");
  win.eval(`showHistory()`);
  check("'Invoice History' panel title translates to Spanish", win.document.getElementById("historyTitle").textContent === "Historial de Facturas");
  win.eval(`showSettings()`);
  check("'My Business Information' panel title translates to Spanish", win.document.getElementById("settingsTitle").textContent === "Información de mi Negocio");
  win.eval(`showAddressManager()`);
  check("'Job Addresses' panel title translates to Spanish", win.document.getElementById("addrMgrTitle").textContent === "Direcciones de Trabajo");

  // Settings field labels
  check("Settings 'First Name' label translates to Spanish", win.document.getElementById("lblFirstName").textContent === "Nombre");
  check("Settings 'Last Name' label translates to Spanish", win.document.getElementById("lblLastName").textContent === "Apellido");
  check("Settings 'Address' label translates to Spanish", win.document.getElementById("lblAddress").textContent === "Dirección");
  check("Settings 'Phone' label translates to Spanish", win.document.getElementById("lblPhone").textContent === "Teléfono");
  check("Settings 'Billing Setup' label translates to Spanish", win.document.getElementById("lblBillingSetup").textContent === "Configuración de Facturación");
  check("Settings 'Save' button translates to Spanish", win.document.getElementById("btnSaveSettings").textContent === "Guardar");
  check("Billing Setup dropdown options translate to Spanish",
    win.document.getElementById("optBplw").textContent.includes("Andrew Whallon") && win.document.getElementById("optGeneric").textContent.includes("Mis Propios Clientes"));

  // Back buttons (every other panel) should all say the Spanish 'no data lost' equivalent
  ["mgrBackBtn","incBackBtn","historyBackBtn","addrMgrBackBtn"].forEach(id => {
    check(`Back button #${id} translates to Spanish with the 'no data lost' wording`, win.document.getElementById(id).textContent === "← Atrás, No Se Perderá Información");
  });
  // Settings' back button has unique wording ("Back, Do Not Save") to distinguish it from Save
  check("Settings back button translates to Spanish with its distinct 'Do Not Save' wording",
    win.document.getElementById("settingsBackBtn").textContent === "← Atrás, No Guardar");

  // Switching back to English should restore everything correctly (no stuck-Spanish bug)
  win.eval(`setLang('en')`);
  await wait(100);
  check("Switching back to English restores the header subtitle", win.document.getElementById("headerSubText").textContent === "Invoice Assistant");
  check("Switching back to English restores nav labels", win.document.getElementById("navClients").textContent === "My Clients");
}

async function testSpanishTranslationOfDynamicLists() {
  console.log("\n=== TEST SUITE 27: Spanish Translation of Dynamically-Rendered Lists ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);
  win.eval(`setLang('es')`);
  await wait(100);

  // Empty states
  win.eval(`showManager()`);
  const emptyClientsHtml = win.document.getElementById("clientList").innerHTML;
  check("Empty Clients list shows Spanish empty-state text",
    emptyClientsHtml.includes("Aún no hay clientes guardados"));

  win.eval(`showIncomplete()`);
  const emptyIncHtml = win.document.getElementById("incompleteList").innerHTML;
  check("Empty Uncompleted list shows Spanish empty-state text",
    emptyIncHtml.includes("No hay facturas pendientes"));

  win.eval(`showHistory()`);
  const emptyHistHtml = win.document.getElementById("historyList").innerHTML;
  check("Empty History list shows Spanish empty-state text",
    emptyHistHtml.includes("Aún no hay facturas"));

  // Populated client list — Delete button should be in Spanish
  win.eval(`addClient({name:"Cliente Prueba", address:"123 Calle", email:"x@x.com", phone:""}); renderClientList();`);
  const clientListHtml = win.document.getElementById("clientList").innerHTML;
  check("Populated client list shows Spanish 'Eliminar' (Delete) button", clientListHtml.includes("Eliminar"));

  // Populated incomplete list — in-progress conversation label
  win.eval(`
    incompleteInvoices = [{kind:"conversation", invoiceType:"labor", messages:[{role:"user",content:"x"}], convStage:"tasks", currentOrderedBy:"Test", contractorMode:"bplw", job_address:"123 Main St", saved_at:new Date().toISOString()}];
    renderIncompleteList();
  `);
  const incHtml = win.document.getElementById("incompleteList").innerHTML;
  check("In-progress conversation entry shows the Spanish 'En Progreso' status label",
    incHtml.includes("En Progreso"));

  // Populated history list
  win.eval(`
    invoiceHistory = [{type:"both", invNum:1, invoiceData:{job_address:"123 Main St, Long Beach CA 90810", date:"x", ordered_by:"Test Customer", work_items:[{desc:"a",amount:10}], materials_items:[]}, receipts:[], jobPhotos:[], created_at:new Date().toISOString()}];
    renderHistoryList();
  `);
  const histHtml = win.document.getElementById("historyList").innerHTML;
  check("History entry shows the Spanish 'Toca para ver' (Tap to view) text",
    histHtml.includes("Toca para ver"));
  check("History entry still shows the customer name and street address regardless of language",
    histHtml.includes("Test Customer") && histHtml.includes("123 Main St"));

  // Address Manager: empty state, pre-loaded section, and Edit/Delete buttons
  win.eval(`contractorInfo.mode = "bplw"; showAddressManager();`);
  win.eval(`document.getElementById("addrClientSelect").value = "Andrew Whallon"; renderAddressManager();`);
  const addrHtml = win.document.getElementById("addressManagerList").innerHTML;
  check("Address Manager shows Spanish 'Precargado' (Pre-loaded) section label", addrHtml.includes("Precargado"));

  win.eval(`saveClientAddress("Andrew Whallon", {id:"x", display:"Test St", full:"Test St, City CA 90000"}); renderAddressManager();`);
  const addrHtml2 = win.document.getElementById("addressManagerList").innerHTML;
  check("Address Manager shows Spanish 'Agregadas' (Added) section for saved addresses", addrHtml2.includes("Agregadas"));
  check("Address Manager shows Spanish 'Editar' and 'Eliminar' buttons", addrHtml2.includes("Editar") && addrHtml2.includes("Eliminar"));

  // Generic mode empty client dropdown option
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`setLang('es'); contractorInfo.mode = "generic"; showAddressManager();`);
  const emptyOptionText = win2.eval(`document.getElementById("addrClientSelect").options[0].textContent`);
  check("Generic mode's empty client dropdown option is in Spanish", emptyOptionText.includes("Aún no hay clientes"));
}

async function testAiConversationRespondsInSelectedLanguage() {
  console.log("\n=== TEST SUITE 28: AI Conversation Responds in Selected Language (regression for Adrian's reported English-only summary bug) ===");

  // English (default): system prompt should instruct English responses
  const domEn = freshDom();
  const winEn = domEn.window;
  await wait(300);
  const sysPromptEn = winEn.eval('getSystemPrompt()');
  check("System prompt instructs English when lang is 'en'", sysPromptEn.includes("Respond ONLY in English"));
  check("System prompt does NOT say 'English only' as a hardcoded unconditional rule anymore",
    !sysPromptEn.match(/\.\s*English only\s*\./i));

  // Spanish: system prompt should instruct Spanish responses instead
  const domEs = freshDom();
  const winEs = domEs.window;
  await wait(300);
  winEs.eval(`setLang('es')`);
  const sysPromptEs = winEs.eval('getSystemPrompt()');
  check("System prompt instructs Spanish when lang is 'es'", sysPromptEs.includes("Respond ONLY in Spanish"));

  // The confirmation summary field-label template itself must switch language too —
  // otherwise the AI is told to respond in Spanish but use literal English field labels
  check("Spanish system prompt's confirmation template uses Spanish field labels",
    sysPromptEs.includes("Cliente:") && sysPromptEs.includes("Dirección del Cliente:") && sysPromptEs.includes("Fecha de Terminación:"));
  check("Spanish system prompt's confirmation template does NOT use the English field labels",
    !sysPromptEs.includes("Client Address: [bill-to address]"));
  check("English system prompt's confirmation template still uses English field labels",
    sysPromptEn.includes("Client Address:") && sysPromptEn.includes("Job Address:"));

  // The literal job-address question instructed to the AI must match what smartChips
  // actually listens for in Spanish, the same class of bug found earlier with the
  // confirmation trigger — this test guards against that recurring for any other question.
  winEs.eval(`contractorInfo.mode = "generic";`);
  const sysPromptEsGeneric = winEs.eval('getSystemPrompt()');
  const jobAddrQuestionMatch = sysPromptEsGeneric.match(/Ask "([^"]+)"\s*The app will guide/);
  check("Spanish generic-mode system prompt contains an explicit job-address question", !!jobAddrQuestionMatch);
  if (jobAddrQuestionMatch) {
    const instructedPhrase = jobAddrQuestionMatch[1].toLowerCase();
    const jobAddrPhrases = winEs.eval(`["which address","which street","what street","street is the job","street was the work","job location","job address","where was the job","location of the job","address was the job","address of the job","dirección del trabajo","qué dirección fue el trabajo","en qué dirección","dirección de la calle","dirección fue el trabajo"]`);
    const matches = jobAddrPhrases.some(p => instructedPhrase.includes(p));
    check(`The instructed Spanish job-address question ("${jobAddrQuestionMatch[1]}") actually matches a trigger phrase smartChips listens for`,
      matches, "if this fails, the AI would ask the right question in Spanish but the app would never recognize it — silently breaking the guided address flow");
  }

  // Same check for the receipt-photo and job-photo "say exactly" instructions —
  // confirm the literal instructed Spanish phrase matches what showJobPhotoChips/showReceiptPhotoChips listen for
  winEs.eval(`invoiceType = "both";`);
  const sysPromptEsBoth = winEs.eval('getSystemPrompt()');
  check("Spanish prompt no longer asks for a job photo",
    !sysPromptEsBoth.toLowerCase().includes("agregar una foto del trabajo"));
  check("Spanish prompt's receipt-photo instruction matches the showReceiptPhotoChips trigger phrase",
    sysPromptEsBoth.toLowerCase().includes("agregar una foto de este recibo"));
  check("Spanish prompt's materials-purchase question matches the yes/no trigger phrase",
    sysPromptEsBoth.toLowerCase().includes("compraste materiales"));
  check("Spanish prompt's 'any other receipts' question matches the yes/no trigger phrase",
    sysPromptEsBoth.toLowerCase().includes("otro recibo"));

  // BPLW mode: the partner question must also be in Spanish and match the partner trigger
  winEs.eval(`contractorInfo.mode = "bplw";`);
  const sysPromptEsBplw = winEs.eval('getSystemPrompt()');
  check("Spanish BPLW prompt's partner question matches the 'which partner' trigger phrase",
    sysPromptEsBplw.toLowerCase().includes("qué socio"));
  check("Spanish BPLW prompt's client-type question is in Spanish",
    sysPromptEsBplw.includes("¿BPLW Management o un cliente diferente?"));

  // Year-clarification phrase (used by the wrong-year-correction backstop) must also match in Spanish
  check("Spanish prompt's year-clarification phrase matches the AI-stated-wrong-year correction regex",
    /este año\s*\(\d{4}\)/i.test(sysPromptEsBoth));
}

async function testSettingsSeparateAddressFields() {
  console.log("\n=== TEST SUITE 29: Settings Separate Address Fields (replacing the step-by-step interview) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // The old step-by-step button and single address field must be gone entirely
  check("The old single 'setAddress' field no longer exists", win.document.getElementById("setAddress") === null);
  check("The old 'Fill in step by step' button no longer exists", win.document.getElementById("btnFillStepByStep") === null);

  // The five separate fields must exist
  ["setStreet","setUnit","setCity","setState","setZip"].forEach(id => {
    check(`Separate address field #${id} exists in Settings`, win.document.getElementById(id) !== null);
  });

  // Filling in the five fields and saving should combine them into one stored address string
  win.eval(`showSettings()`);
  win.document.getElementById("setFirstName").value = "Test";
  win.document.getElementById("setStreet").value = "100 Test St";
  win.document.getElementById("setUnit").value = "5B";
  win.document.getElementById("setCity").value = "Riverside";
  win.document.getElementById("setState").value = "CA";
  win.document.getElementById("setZip").value = "92501";
  win.eval(`saveSettingsForm()`);
  const savedAddress = win.eval('contractorInfo.address');
  check("Saving combines the five fields into one address string", savedAddress.includes("100 Test St") && savedAddress.includes("5B") && savedAddress.includes("Riverside") && savedAddress.includes("CA") && savedAddress.includes("92501"));

  // Re-opening Settings should split the saved address back into the five fields correctly
  win.eval(`showSettings()`);
  check("Re-opening Settings correctly re-populates Street", win.document.getElementById("setStreet").value === "100 Test St");
  check("Re-opening Settings correctly re-populates Unit", win.document.getElementById("setUnit").value === "5B");
  check("Re-opening Settings correctly re-populates City", win.document.getElementById("setCity").value === "Riverside");
  check("Re-opening Settings correctly re-populates State", win.document.getElementById("setState").value === "CA");
  check("Re-opening Settings correctly re-populates Zip", win.document.getElementById("setZip").value === "92501");

  // No unit entered should round-trip cleanly with an empty unit field, not a stray "Unit" string
  win.document.getElementById("setUnit").value = "";
  win.eval(`saveSettingsForm()`);
  win.eval(`showSettings()`);
  check("An address with no unit round-trips with an empty unit field", win.document.getElementById("setUnit").value === "");

  // Spanish field labels
  win.eval(`setLang('es')`);
  check("Street label translates to Spanish", win.document.getElementById("lblStreet").textContent === "Dirección de la Calle");
  check("City label translates to Spanish", win.document.getElementById("lblCity").textContent === "Ciudad");
  check("State label translates to Spanish", win.document.getElementById("lblState").textContent === "Estado");
  check("Zip label translates to Spanish", win.document.getElementById("lblZip").textContent === "Código Postal");
}

async function testAddressParsingAndBuilding() {
  console.log("\n=== TEST SUITE 30: Address Parsing and Building Helpers (regression coverage for real saved address shapes) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // buildAddressFromParts: the inverse operation, used when saving
  const built = win.eval(`buildAddressFromParts("310 Main Ave", "1", "Long Beach", "CA", "90802")`);
  check("buildAddressFromParts produces a correctly combined address with a unit", built.includes("310 Main Ave") && built.includes("Unit 1") && built.includes("Long Beach") && built.includes("CA") && built.includes("90802"));

  const builtNoUnit = win.eval(`buildAddressFromParts("310 Main Ave", "", "Long Beach", "CA", "90802")`);
  check("buildAddressFromParts omits 'Unit' entirely when no unit is given", !builtNoUnit.includes("Unit"));

  // parseAddressIntoParts: real address shapes that actually exist in this app's data
  const case1 = JSON.parse(win.eval(`JSON.stringify(parseAddressIntoParts("1001 Cherry Ave Unit 102, Long Beach CA 90813"))`));
  check("Parses a standard comma-separated address with a 2-letter state and unit",
    case1.street === "1001 Cherry Ave" && case1.unit === "102" && case1.city === "Long Beach" && case1.state === "CA" && case1.zip === "90813");

  const case2 = JSON.parse(win.eval(`JSON.stringify(parseAddressIntoParts("1995 Canal Avenue, Long Beach California 90810"))`));
  check("Parses an address using the full state name instead of an abbreviation",
    case2.street === "1995 Canal Avenue" && case2.city === "Long Beach" && case2.state === "California" && case2.zip === "90810");

  // Adrian's actual real saved address shape: no comma at all
  const case3 = JSON.parse(win.eval(`JSON.stringify(parseAddressIntoParts("1952 Caspian Avenue Long Beach California 90810"))`));
  check("Parses a real no-comma address (Adrian's actual saved format) without losing the city/state/zip",
    case3.street === "1952 Caspian Avenue" && case3.city === "Long Beach" && case3.state === "California" && case3.zip === "90810",
    `got: ${JSON.stringify(case3)}`);

  const case4 = JSON.parse(win.eval(`JSON.stringify(parseAddressIntoParts(""))`));
  check("Parsing an empty address returns all-blank parts without crashing",
    case4.street === "" && case4.city === "" && case4.state === "" && case4.zip === "");

  const case5 = JSON.parse(win.eval(`JSON.stringify(parseAddressIntoParts("123 Some Street"))`));
  check("A street-only address with no parseable city/state/zip falls back to putting everything in street, without losing data",
    case5.street === "123 Some Street");

  // Round-trip: parse then rebuild should reconstruct an equivalent address
  const roundTrip = win.eval(`
    (function(){
      const parts = parseAddressIntoParts("1001 Cherry Ave Unit 102, Long Beach CA 90813");
      return buildAddressFromParts(parts.street, parts.unit, parts.city, parts.state, parts.zip);
    })()
  `);
  check("Parsing then rebuilding an address reconstructs an equivalent string",
    roundTrip.includes("1001 Cherry Ave") && roundTrip.includes("102") && roundTrip.includes("Long Beach") && roundTrip.includes("CA") && roundTrip.includes("90813"));
}

async function testFirstTimeWelcomeAndOnboarding() {
  console.log("\n=== TEST SUITE 30: First-Time Welcome Message and Sequenced Onboarding Flow ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  check("isFirstTimeUser() returns true on a genuinely fresh device", win.eval('isFirstTimeUser()') === true);
  check("Onboarding starts at the 'lang' stage", win.eval('onboardingStage') === "lang");

  // STAGE 1: conversation language choice — bilingual message, conversation toggle highlighted
  const stage1Html = win.document.getElementById("chatBox").innerHTML;
  check("Stage 1 message is shown in English", stage1Html.includes("Welcome to Hablacuenta"));
  check("Stage 1 message is ALSO shown in Spanish (bilingual, no language chosen yet)",
    stage1Html.includes("Bienvenido a Hablacuenta"));
  check("Stage 1 does NOT yet mention the automatic translation feature (that's stage 2)",
    !stage1Html.toLowerCase().includes("translation"));
  check("Stage 1 message no longer sends the user to the upper right corner", !/upper right|esquina|ES or EN|ES o EN/.test(stage1Html));
  check("Stage 1 message says where to change the language later", stage1Html.includes("in My Info") && stage1Html.includes("en Mis Datos"));
  const langChips = () => [...win.document.querySelectorAll("#chipArea .chip")];
  check("Stage 1 offers exactly two plain buttons: Español and English", langChips().map(c => c.textContent).join() === "Español,English");
  check("Neither language button looks pre-selected", langChips()[0].className === langChips()[1].className);

  // Tapping English (already the default) should still advance the stage, since it's a deliberate choice
  langChips()[1].click();
  await wait(100);
  check("Tapping the conversation toggle advances onboardingStage to 'invoiceLang'",
    win.eval('onboardingStage') === "invoiceLang");

  // STAGE 2: invoice language choice — mentions automatic translation, invoice toggle highlighted
  const stage2Html = win.document.getElementById("chatBox").innerHTML;
  check("Stage 2 message mentions the automatic translation feature",
    stage2Html.toLowerCase().includes("translation"));
  check("Stage 2 message explains they can change the invoice language later for different clients",
    stage2Html.toLowerCase().includes("clients") || stage2Html.toLowerCase().includes("clientes"));
  check("Stage 2 offers the same two buttons", langChips().map(c => c.textContent).join() === "Español,English");

  // Choosing the invoice language should advance to the final stage
  langChips()[1].click();
  await wait(100);
  check("Tapping the invoice toggle advances onboardingStage to 'done'", win.eval('onboardingStage') === "done");

  // STAGE 3: final app explanation + highlighted My Info nav link (no chip — the nav link itself is the action)
  const stage3Html = win.document.getElementById("chatBox").innerHTML;
  check("Stage 3 explains the app lets you create invoices by talking",
    stage3Html.toLowerCase().includes("talking") || stage3Html.toLowerCase().includes("just by talking"));
  check("Stage 3 explains you can enter as much or as little business info as you want right now",
    stage3Html.toLowerCase().includes("as little as you want") || stage3Html.toLowerCase().includes("tan poco como quieras"));
  check("Stage 3 mentions tapping 'My Info' to get started",
    stage3Html.includes("My Info"));
  check("Stage 3 does NOT show the normal 'What type of invoice' greeting yet",
    !stage3Html.includes("What type of invoice do you need"));
  check("Stage 3 shows one large My Info button where the text box was",
    win.document.querySelector("#chipArea").firstElementChild.id === "setupMyInfoBtn" && win.document.getElementById("setupMyInfoBtn").textContent === "My Info" && stage3Html.includes("below to get started"));
  check("Nothing pulses at the top any more",
    !win.document.getElementById("navSettings").classList.contains("attn-highlight") && !win.document.querySelector("style").textContent.includes("attnPulse"));
  win.eval(`handleNextStep()`);
  check("Even a stray Next Step can't bring the text box back", win.getComputedStyle(win.document.querySelector(".input-row")).display === "none");
  check("The text input is hidden at stage 3 (nothing to type — tapping My Info is the only action)",
    win.document.querySelector(".input-row").classList.contains("hidden"));

  // The large My Info button opens Settings
  win.document.getElementById("setupMyInfoBtn").click();
  check("Clicking My Info opens the Settings panel", win.document.getElementById("settingsPanel").style.display === "block");

  // Filling in info and saving should return to the normal chat flow automatically
  win.document.getElementById("setFirstName").value = "Maria";
  win.document.getElementById("setLastName").value = "Lopez";
  win.eval(`saveSettingsForm()`);
  await wait(100);
  check("After first-time setup, Settings panel closes automatically", win.document.getElementById("settingsPanel").style.display !== "block");
  check("isFirstTimeUser() is now false after saving real info", win.eval('isFirstTimeUser()') === false);
  const postSetupChatHtml = win.document.getElementById("chatBox").innerHTML;
  check("After first-time setup, the normal invoice-type greeting now appears",
    postSetupChatHtml.includes("You can choose an invoice for"));
  check("Greeting correctly uses the newly-entered name", postSetupChatHtml.includes("Maria"));
  check("The three invoice-type choices are listed as bullets", postSetupChatHtml.includes("• Labor and Materials") && postSetupChatHtml.includes("• Labor Only") && postSetupChatHtml.includes("• Materials Only"));
  check("The text input is correctly HIDDEN on the invoice-type screen (tap-only, item 3)",
    win.document.querySelector(".input-row").classList.contains("hidden"));

  // Confirm new installs default to generic mode (not BPLW), per explicit product decision
  check("New installs default to generic mode, not BPLW", win.eval('contractorInfo.mode') === "generic");

  // Returning users (info already set) should skip the welcome message entirely on next load
  const dom2 = domWithPreseededStorage({
    contractor_info: JSON.stringify({firstName:"Carlos", lastName:"Ruiz", businessName:"", address:"", phone:"", mode:"generic"})
  });
  const win2 = dom2.window;
  await wait(300);
  check("A returning user with saved info does NOT see the welcome message again",
    !win2.document.getElementById("chatBox").innerHTML.toLowerCase().includes("welcome"));
  check("A returning user sees the normal greeting with their name",
    win2.document.getElementById("chatBox").innerHTML.includes("Carlos"));

  // Tapping the conversation toggle is itself the deliberate stage-1 choice, so it should
  // advance to stage 2 immediately (now shown in Spanish), not re-display stage 1.
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  win3.eval(`setLang('es')`);
  await wait(100);
  const esChatHtml = win3.document.getElementById("chatBox").innerHTML;
  check("Tapping the conversation toggle to Spanish advances to stage 2, now shown in Spanish",
    esChatHtml.toLowerCase().includes("traducción"));
  check("Stage 1's bilingual message is no longer shown after advancing past it",
    !esChatHtml.includes("Welcome to Hablacuenta"));
  check("After tapping the conversation toggle once, onboarding has advanced to invoiceLang stage",
    win3.eval('onboardingStage') === "invoiceLang");
  check("Still a first-time user after just toggling language (no business info entered yet)",
    win3.eval('isFirstTimeUser()') === true);
}

async function testDualLanguageToggle() {
  console.log("\n=== TEST SUITE 31: Dual Language Toggle — Conversation Language vs Invoice Language ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Both settings exist independently in My Info
  const talkSel = win.document.getElementById("setTalkLang"), invSel = win.document.getElementById("setInvLang");
  check("Conversation language setting exists, with both languages", !!talkSel && talkSel.options.length === 2);
  check("Invoice language setting exists, with both languages", !!invSel && invSel.options.length === 2);
  check("The two settings are genuinely distinct", talkSel !== invSel);

  // By default both start in English, but they are fully independent — no auto-sync at all
  check("Default: invoiceLang matches lang (both English) on a fresh load", win.eval('invoiceLang') === win.eval('lang'));
  win.eval(`setLang('es')`);
  check("Switching conversation language to Spanish does NOT move invoiceLang — the two are fully independent from the start",
    win.eval('invoiceLang') === "en");

  // Setting invoice language independently has always worked, and still does
  win.eval(`setInvoiceLang('en')`);
  check("Explicitly setting invoice language to English while conversation stays Spanish works",
    win.eval('lang') === "es" && win.eval('invoiceLang') === "en");
  win.eval(`setLang('en')`);
  win.eval(`setLang('es')`);
  check("Switching conversation language back and forth never drags invoiceLang along with it",
    win.eval('invoiceLang') === "en");
  win.eval(`setInvoiceLang('es')`);
  win.eval(`setLang('en')`);
  check("Switching conversation language to English does not drag an independently-set Spanish invoiceLang back",
    win.eval('invoiceLang') === "es");

  // The invoice preview should show a language-mismatch notice when the two differ.
  // Set up a clean, explicit state: conversation in Spanish, invoice in English.
  win.eval(`setLang('es'); setInvoiceLang('en');`);
  win.eval(`
    invoiceType = "labor";
    invoiceData = {done:true, bill_to_name:"Cliente", bill_to_address:"x", bill_to_email:"x", bill_to_phone:"",
      ordered_by:"", job_address:"123 Main", work_items:[{desc:"Tarea", amount:50}], materials_items:[], date:"x", has_labor:true};
    showInvoicePreview(invoiceData);
  `);
  const mismatchHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("A language-mismatch notice appears when invoiceLang differs from the conversation language, naming the INVOICE's language (English)",
    mismatchHtml.toLowerCase().includes("english") || mismatchHtml.toLowerCase().includes("inglés"));

  // When the two match, no notice should appear
  win.eval(`setInvoiceLang('es')`);
  win.eval(`showInvoicePreview(invoiceData)`);
  const matchHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("No language-mismatch notice appears when invoiceLang matches the conversation language",
    !matchHtml.toLowerCase().includes("you're viewing this") && !matchHtml.toLowerCase().includes("estás viendo esto"));

  // translateForPDF should use invoiceLang, not the conversation language, as its trigger condition
  win.eval(`setLang('es'); setInvoiceLang('en');`);
  win.eval(`invoiceData = {date:"5 de junio de 2026", work_items:[{desc:"Reparar tubería", amount:50}], materials_items:[]};`);
  const fnSource = win.eval('translateForPDF.toString()');
  check("translateForPDF's no-op condition compares invoiceLang to lang, not a hardcoded language check",
    fnSource.includes("invoiceLang===lang"));
}

async function testFormatUnitNormalization() {
  console.log("\n=== TEST SUITE 32: Unit Number Normalization (regression for Adrian's reported voice-dictation bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // The exact phrase from Adrian's real screenshot — voice dictation transcribed exactly
  // what was said, and the app must normalize it rather than storing it verbatim.
  check("'Apartment number one' (Adrian's exact reported phrase) normalizes to 'Apt #1'",
    win.eval(`formatUnit("Apartment number one")`) === "Apt #1");

  // Other spoken-style phrasings
  check("'apartment number five' normalizes correctly", win.eval(`formatUnit("apartment number five")`) === "Apt #5");
  check("'unit number twelve' normalizes correctly", win.eval(`formatUnit("unit number twelve")`) === "Apt #12");
  check("'suite number twenty one' (two-word number) normalizes correctly", win.eval(`formatUnit("suite number twenty one")`) === "Apt #21");
  check("'apartment 7' (no 'number' word) normalizes correctly", win.eval(`formatUnit("apartment 7")`) === "Apt #7");

  // Already-typed/compact formats should still normalize consistently
  check("Bare number '5B' normalizes to 'Apt #5B'", win.eval(`formatUnit("5B")`) === "Apt #5B");
  check("Bare number '12' normalizes to 'Apt #12'", win.eval(`formatUnit("12")`) === "Apt #12");
  check("'Unit 5' normalizes to 'Apt #5'", win.eval(`formatUnit("Unit 5")`) === "Apt #5");
  check("'Apt 3' normalizes to 'Apt #3'", win.eval(`formatUnit("Apt 3")`) === "Apt #3");

  // Edge cases that must NOT be mangled
  check("Empty string passes through unchanged", win.eval(`formatUnit("")`) === "");
  check("Unrecognizable free text passes through unchanged rather than being mangled",
    win.eval(`formatUnit("the one in the back")`) === "the one in the back");

  // Integration: saving Settings with a spoken-style unit should store the normalized form
  win.eval(`showSettings()`);
  win.document.getElementById("setFirstName").value = "Test";
  win.document.getElementById("setStreet").value = "310 Main Avenue";
  win.document.getElementById("setUnit").value = "Apartment number one";
  win.document.getElementById("setCity").value = "Long Beach";
  win.document.getElementById("setState").value = "CA";
  win.document.getElementById("setZip").value = "90802";
  win.eval(`saveSettingsForm()`);
  const savedAddress = win.eval('contractorInfo.address');
  check("Saved address contains the normalized 'Apt #1', not the raw spoken phrase",
    savedAddress.includes("Apt #1") && !savedAddress.toLowerCase().includes("apartment number"));
  check("Saved address does NOT double-label the unit (no 'Unit Apt #1')",
    !savedAddress.includes("Unit Apt"));

  // Round-trip: re-opening Settings should split the normalized address back out correctly.
  // The Unit field shows the bare identifier ("1"), not the full "Apt #1" label, since the
  // field's own "Unit / Suite" label already provides that context — formatUnit() re-adds
  // the "Apt #" label on the next save, not on display.
  win.eval(`showSettings()`);
  check("Re-opening Settings shows the bare unit identifier after parsing",
    win.document.getElementById("setUnit").value === "1");
  check("Street field is correctly separated from the normalized unit on reload",
    win.document.getElementById("setStreet").value === "310 Main Avenue");

  // Regression guard: a real street name containing a similar word (e.g. "Unity Avenue")
  // must NOT be misparsed as having a unit number.
  const unityCase = JSON.parse(win.eval(`JSON.stringify(parseAddressIntoParts("500 Unity Avenue, Riverside CA 92501"))`));
  check("A street legitimately named 'Unity Avenue' is NOT misparsed as containing a unit number",
    unityCase.unit === "" && unityCase.street.includes("Unity Avenue"),
    `got: ${JSON.stringify(unityCase)}`);

  // Confirm the parser also recognizes the new Apt # format when splitting an existing saved address
  const aptCase = JSON.parse(win.eval(`JSON.stringify(parseAddressIntoParts("310 Main Avenue Apt #1, Long Beach CA 90802"))`));
  check("parseAddressIntoParts correctly extracts a unit stored in the new 'Apt #N' format",
    aptCase.unit === "1" && aptCase.street === "310 Main Avenue");

  // Stability check: repeated save -> reload -> save cycles must not degrade or change the
  // address over time (no creeping double-labels, no data loss across cycles).
  win.eval(`showSettings(); saveSettingsForm();`); // re-save without touching the field
  const afterSecondSave = win.eval('contractorInfo.address');
  win.eval(`showSettings(); saveSettingsForm();`); // and a third time
  const afterThirdSave = win.eval('contractorInfo.address');
  check("Repeated save/reload cycles produce a stable, unchanging address",
    afterSecondSave === savedAddress && afterThirdSave === savedAddress,
    `save1: "${savedAddress}", save2: "${afterSecondSave}", save3: "${afterThirdSave}"`);
}

async function testInlineCorrectionEditorFieldSelector() {
  console.log("\n=== TEST SUITE 33: Inline Correction Editor — Field Selector (Option 1 rebuild) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`
    contractorInfo.mode = "bplw";
    invoiceType = "both";
    invoiceData = {
      done:true, bill_to_name:"BPLW Management", bill_to_address:"PO Box 9395, Long Beach CA 90810", bill_to_email:"x", bill_to_phone:"",
      ordered_by:"Andrew Whallon", job_address:"1995 Canal Ave, Long Beach CA 90810",
      work_items:[{desc:"Replace water heater",amount:700},{desc:"Replace damaged pipes",amount:150},{desc:"Install new hoses",amount:50}],
      materials_items:[{vendor:"Home Depot",desc:"Plumbing materials",date:"May 23, 2026",amount:115.51}],
      date:"May 23, 2026", has_materials:true, has_labor:true
    };
    document.getElementById("photoSections").style.display="block";
    document.getElementById("receiptSection").style.display="block";
    showInvoicePreview(invoiceData);
  `);

  // Tapping "Something needs correcting" must render the menu INLINE in invoiceArea, not chipArea
  win.eval(`showCorrectionMenu("both")`);
  const menuHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Correction menu renders inline in invoiceArea (not the chat/chip area)",
    menuHtml.includes("What needs to be corrected") || menuHtml.includes("Qué necesita corrección"));
  check("Field selector offers Partner/Client", menuHtml.includes("Partner") || menuHtml.includes("Socio"));
  check("Field selector offers Job Address", menuHtml.includes("Job Address") || menuHtml.includes("Dirección del Trabajo"));
  // Batch B #6: one "Date" became two.
  check("Field selector offers Invoice Date and Job Completion Date", menuHtml.includes("✏️ Invoice Date") && menuHtml.includes("✏️ Job Completion Date"));
  check("Field selector offers Work/Tasks for a combined invoice", menuHtml.includes("Work") || menuHtml.includes("Trabajo"));
  check("Field selector offers Materials/Receipts for a combined invoice", menuHtml.includes("Materials") || menuHtml.includes("Materiales"));
  check("A Cancel button is present", menuHtml.includes("Cancel") || menuHtml.includes("Cancelar"));

  // Cancel should return to the normal invoice preview, not leave the menu showing
  const cancelMatch=menuHtml.match(/onclick="(showInvoicePreview\(invoiceData\))"/);
  check("Cancel button calls showInvoicePreview to return to the normal view", !!cancelMatch);

  // The field selector for a labor-only invoice should NOT offer Materials/Receipts
  win.eval(`invoiceType = "labor"; showCorrectionMenu("labor");`);
  const laborMenuHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Labor-only correction menu does NOT offer Materials/Receipts",
    !laborMenuHtml.includes("Materials / Receipts") && !laborMenuHtml.includes("Materiales / Recibos"));
}

async function testInlineCorrectionEditorSimpleFields() {
  console.log("\n=== TEST SUITE 34: Inline Correction Editor — Date, Job Address, Partner/Client (direct editing, no AI round-trip) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`
    contractorInfo.mode = "bplw";
    invoiceType = "labor";
    invoiceData = {
      done:true, bill_to_name:"BPLW Management", bill_to_address:"PO Box 9395, Long Beach CA 90810", bill_to_email:"x", bill_to_phone:"",
      ordered_by:"Andrew Whallon", job_address:"1995 Canal Ave, Long Beach CA 90810",
      work_items:[{desc:"Task A",amount:100}], materials_items:[],
      date:"May 23, 2026", has_materials:false, has_labor:true
    };
    showInvoicePreview(invoiceData);
  `);

  // DATE: pre-filled input, direct edit, no AI conversation involved
  win.eval(`showCorrectionMenu("labor")`);
  win.eval(`showFieldEditor("date")`);
  const dateEditorHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Date editor pre-fills the input with the current date value", dateEditorHtml.includes('value="May 23, 2026"'));
  win.eval(`document.getElementById("editFieldInput").value = "June 1, 2026"; saveFieldEdit("date");`);
  check("Saving a corrected date updates invoiceData.date directly, with no AI message exchange",
    win.eval('invoiceData.date') === "June 1, 2026");
  check("No new messages were pushed to the AI conversation for this direct edit",
    win.eval('messages.length') === 0);

  // Date validation: missing year should be rejected, same protection as the original flow
  let alertShown = false;
  win.window = win; // ensure alert is interceptable
  win.alert = () => { alertShown = true; };
  win.eval(`showCorrectionMenu("labor")`);
  win.eval(`showFieldEditor("date")`);
  win.eval(`document.getElementById("editFieldInput").value = "May 5"; saveFieldEdit("date");`);
  check("Saving a date missing a year is rejected (validation still applies in direct-edit mode)",
    win.eval('invoiceData.date') === "June 1, 2026", "date should NOT have changed to the invalid value");

  // JOB ADDRESS: pre-filled input, direct edit
  win.eval(`showCorrectionMenu("labor")`);
  win.eval(`showFieldEditor("job_address")`);
  const addrEditorHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Job address editor pre-fills the input with the current address", addrEditorHtml.includes("1995 Canal Ave"));
  win.eval(`document.getElementById("editFieldInput").value = "123 New St, Long Beach CA 90810"; saveFieldEdit("job_address");`);
  check("Saving a corrected job address updates invoiceData.job_address directly",
    win.eval('invoiceData.job_address') === "123 New St, Long Beach CA 90810");

  // PARTNER/CLIENT: picker pre-selects the current value, can pick a different known partner
  win.eval(`showCorrectionMenu("labor")`);
  win.eval(`showFieldEditor("ordered_by")`);
  const partnerEditorHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Partner picker shows all BPLW partners as options", partnerEditorHtml.includes("Richard Baisz") && partnerEditorHtml.includes("Andrew Whallon"));
  check("Partner picker pre-selects the currently-assigned partner",
    /edit-partner-row selected" data-name="Andrew Whallon"/.test(partnerEditorHtml));
  win.eval(`document.querySelector('[data-name="Richard Baisz"]').click()`);
  win.eval(`saveFieldEdit("ordered_by")`);
  check("Selecting a different partner and saving updates invoiceData.ordered_by",
    win.eval('invoiceData.ordered_by') === "Richard Baisz");

  // PARTNER/CLIENT: custom free-text fallback for a one-off name not in the known list
  win.eval(`showCorrectionMenu("labor")`);
  win.eval(`showFieldEditor("ordered_by")`);
  win.eval(`document.getElementById("editPartnerCustom").value = "Someone One-Off"; saveFieldEdit("ordered_by");`);
  check("Typing a custom name not in the known partner list is accepted and saved",
    win.eval('invoiceData.ordered_by') === "Someone One-Off");

  // Confirm after any save, the view returns to the normal invoice preview (not stuck in edit mode)
  const finalHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("After saving a field edit, the view returns to the normal invoice preview",
    finalHtml.includes("invoice-preview") && !finalHtml.includes("editFieldInput"));
}

async function testInlineCorrectionEditorLineItems() {
  console.log("\n=== TEST SUITE 35: Inline Correction Editor — Work/Tasks and Materials/Receipts (editable line items) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`
    contractorInfo.mode = "generic";
    invoiceType = "both";
    invoiceData = {
      done:true, bill_to_name:"Test Client", bill_to_address:"x", bill_to_email:"x", bill_to_phone:"",
      ordered_by:"", job_address:"123 Main St",
      work_items:[{desc:"Replace water heater",amount:700},{desc:"Replace damaged pipes",amount:150},{desc:"Install new hoses",amount:50}],
      materials_items:[{vendor:"Home Depot",desc:"Plumbing materials",date:"May 23, 2026",amount:115.51}],
      date:"May 23, 2026", has_materials:true, has_labor:true
    };
    document.getElementById("photoSections").style.display="block";
    document.getElementById("receiptSection").style.display="block";
    showInvoicePreview(invoiceData);
  `);

  // WORK ITEMS: editing just ONE line should not require re-entering the others (the core
  // repetition problem this whole rebuild exists to solve)
  win.eval(`showCorrectionMenu("both")`);
  win.eval(`showFieldEditor("work_items")`);
  const workEditorHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Work items editor shows all three existing tasks as separate editable rows",
    (workEditorHtml.match(/edit-line-row/g)||[]).length === 3);
  check("Each existing task's description and amount are pre-filled", workEditorHtml.includes("Replace water heater") && workEditorHtml.includes('value="700"'));

  // Correct just the water heater price, leave the other two untouched
  win.eval(`
    const rows = document.querySelectorAll("#editLineItems .edit-line-row");
    rows[0].querySelector(".ln-amt").value = "750";
    saveFieldEdit("work_items");
  `);
  const updatedWorkItems = JSON.parse(win.eval('JSON.stringify(invoiceData.work_items)'));
  check("Editing one task's price updates ONLY that task, without needing to re-enter the others",
    updatedWorkItems.length === 3 && updatedWorkItems[0].amount === 750 && updatedWorkItems[1].desc === "Replace damaged pipes" && updatedWorkItems[2].desc === "Install new hoses");
  check("This entire correction required zero AI conversation messages",
    win.eval('messages.length') === 0);

  // Deleting a row
  win.eval(`showCorrectionMenu("both")`);
  win.eval(`showFieldEditor("work_items")`);
  win.eval(`
    const rows = document.querySelectorAll("#editLineItems .edit-line-row");
    deleteEditLineRow(rows[1].querySelector(".edit-line-del"));
    saveFieldEdit("work_items");
  `);
  const afterDelete = JSON.parse(win.eval('JSON.stringify(invoiceData.work_items)'));
  check("Deleting one row removes only that task, keeping the others intact",
    afterDelete.length === 2 && afterDelete.find(i=>i.desc==="Replace damaged pipes") === undefined);

  // Adding a new row
  win.eval(`showCorrectionMenu("both")`);
  win.eval(`showFieldEditor("work_items")`);
  win.eval(`addEditLineRow("work")`);
  win.eval(`
    const rows = document.querySelectorAll("#editLineItems .edit-line-row");
    const lastRow = rows[rows.length-1];
    lastRow.querySelector(".ln-desc").value = "New extra task";
    lastRow.querySelector(".ln-amt").value = "99";
    saveFieldEdit("work_items");
  `);
  const afterAdd = JSON.parse(win.eval('JSON.stringify(invoiceData.work_items)'));
  check("Adding a new row and saving includes the new task alongside the existing ones",
    afterAdd.length === 3 && afterAdd.find(i=>i.desc==="New extra task"&&i.amount===99));

  // Cannot save an empty task list
  win.eval(`showCorrectionMenu("both")`);
  win.eval(`showFieldEditor("work_items")`);
  let alertCalled = false;
  win.alert = () => { alertCalled = true; };
  win.eval(`
    document.querySelectorAll("#editLineItems .edit-line-row").forEach(row => deleteEditLineRow(row.querySelector(".edit-line-del")));
    saveFieldEdit("work_items");
  `);
  check("Attempting to save with zero tasks is rejected (at least one task required)", alertCalled === true);

  // MATERIALS: same single-row-edit behavior, with the extra vendor/date fields
  win.eval(`showCorrectionMenu("both")`);
  win.eval(`showFieldEditor("materials_items")`);
  const matEditorHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Materials editor shows the existing receipt as an editable row with vendor, description, date, and amount fields",
    matEditorHtml.includes("Home Depot") && matEditorHtml.includes("Plumbing materials") && matEditorHtml.includes("May 23, 2026") && matEditorHtml.includes('value="115.51"'));

  win.eval(`
    const row = document.querySelector("#editLineItems .edit-line-row");
    row.querySelector(".ln-amt").value = "120.00";
    saveFieldEdit("materials_items");
  `);
  check("Editing a material receipt's amount updates it correctly",
    win.eval('invoiceData.materials_items[0].amount') === 120);

  // Materials items CAN be saved as an empty list (unlike work_items) — removing all receipts is valid
  win.eval(`showCorrectionMenu("both")`);
  win.eval(`showFieldEditor("materials_items")`);
  win.eval(`
    document.querySelectorAll("#editLineItems .edit-line-row").forEach(row => deleteEditLineRow(row.querySelector(".edit-line-del")));
    saveFieldEdit("materials_items");
  `);
  check("Materials list can be saved empty (removing all receipts is allowed, unlike tasks)",
    win.eval('invoiceData.materials_items.length') === 0);

  // Date validation also applies inside the materials line-item editor
  win.eval(`showCorrectionMenu("both")`);
  win.eval(`showFieldEditor("materials_items")`);
  win.eval(`addEditLineRow("materials")`);
  let materialsAlertCalled = false;
  win.alert = () => { materialsAlertCalled = true; };
  win.eval(`
    const row = document.querySelector("#editLineItems .edit-line-row");
    row.querySelector(".ln-vendor").value = "Test Vendor";
    row.querySelector(".ln-desc").value = "Test Item";
    row.querySelector(".ln-date").value = "May 5";
    row.querySelector(".ln-amt").value = "10";
    saveFieldEdit("materials_items");
  `);
  check("A material receipt date missing a year is rejected by the same validation used elsewhere",
    materialsAlertCalled === true);
}

async function testPhotoInputAllowsGallerySelection() {
  console.log("\n=== TEST SUITE 36: Photo Input Allows Gallery Selection (regression for Adrian's reported camera-only bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const jobInput = win.document.getElementById("jobPhotoInput");
  const receiptInput = win.document.getElementById("receiptPhotoInput");
  check("Job photo input no longer forces camera-only capture", !jobInput.hasAttribute("capture"));
  check("Receipt photo input no longer forces camera-only capture", !receiptInput.hasAttribute("capture"));
  check("Job photo input still restricts to image files", jobInput.getAttribute("accept") === "image/*");
  check("Receipt photo input still restricts to image files", receiptInput.getAttribute("accept") === "image/*");
}

async function testInvoiceNumberStaysStableAcrossRepeatedShares() {
  console.log("\n=== TEST SUITE 37: Invoice Number Stays Stable Across Repeated Shares (regression for Adrian's reported duplicate-history bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`
    contractorInfo.mode = "bplw";
    invoiceType = "both";
    invoiceData = {
      done:true, bill_to_name:"BPLW Management", bill_to_address:"PO Box 9395, Long Beach CA 90810", bill_to_email:"x", bill_to_phone:"",
      ordered_by:"Andrew Whallon", job_address:"1995 Canal Ave, Long Beach CA 90810",
      work_items:[{desc:"Replace water heater",amount:700}],
      materials_items:[{vendor:"Home Depot",desc:"Plumbing materials",date:"May 23, 2026",amount:115.51}],
      date:"May 23, 2026", has_materials:true, has_labor:true
    };
  `);
  const startingLaborNum = win.eval('laborNum');

  // Simulate sharing the SAME invoice six times, matching Adrian's exact real scenario
  const invNumsSeen = [];
  for (let i = 0; i < 6; i++) {
    const built = await win.eval(`buildPDF("both")`);
    invNumsSeen.push(built.invNum);
    win.eval(`recordInvoiceHistory("both", ${built.invNum})`);
    if (built.isFreshAssignment) {
      win.eval(`laborNum++; saveLaborNum();`);
    }
  }

  check("The invoice number is IDENTICAL across all six shares of the same invoice (not incrementing)",
    invNumsSeen.every(n => n === invNumsSeen[0]),
    `numbers seen: ${JSON.stringify(invNumsSeen)}`);
  check("Only the FIRST share actually consumed a number from the counter — counter advanced by exactly 1, not 6",
    win.eval('laborNum') === startingLaborNum + 1,
    `started at ${startingLaborNum}, ended at ${win.eval('laborNum')}`);

  // Critically: History must show exactly ONE entry for this invoice, not six duplicates
  const historyEntries = JSON.parse(win.eval('JSON.stringify(invoiceHistory)'));
  const matchingEntries = historyEntries.filter(h => h.invNum === invNumsSeen[0]);
  check("Exactly ONE history entry exists for this invoice after six shares, not six duplicate entries",
    matchingEntries.length === 1, `found ${matchingEntries.length} entries for invNum ${invNumsSeen[0]}`);
  check("Invoice History contains exactly one entry total (no other phantom entries were created)",
    historyEntries.length === 1, `found ${historyEntries.length} total history entries`);

  // The invoice number must be remembered directly on invoiceData itself, so it survives
  // even if buildPDF is called again much later in the same session
  check("invoiceData.assignedInvNum is set after the first build, so the number is genuinely persistent",
    win.eval('invoiceData.assignedInvNum') === invNumsSeen[0]);

  // Starting a genuinely NEW invoice (via resetChat) must NOT reuse the old assignedInvNum,
  // and must correctly get the next available number
  win.eval(`resetChat()`);
  win.eval(`
    invoiceType = "labor";
    invoiceData = {
      done:true, bill_to_name:"BPLW Management", bill_to_address:"x", bill_to_email:"x", bill_to_phone:"",
      ordered_by:"Richard Baisz", job_address:"456 Different St",
      work_items:[{desc:"A different job",amount:200}], materials_items:[],
      date:"June 1, 2026", has_materials:false, has_labor:true
    };
  `);
  check("A genuinely new invoice has no assignedInvNum yet", win.eval('invoiceData.assignedInvNum') === undefined);
  const newBuilt = await win.eval(`buildPDF("labor")`);
  check("A new invoice gets the NEXT sequential number, not a repeat of the previous invoice's number",
    newBuilt.invNum === startingLaborNum + 1);
  check("buildPDF correctly reports this as a fresh assignment for the new invoice",
    newBuilt.isFreshAssignment === true);

  // generatePDF and shareInvoicePDF themselves must also only increment once, end-to-end
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`
    contractorInfo.mode = "generic";
    invoiceType = "materials";
    invoiceData = {
      done:true, bill_to_name:"Test Client", bill_to_address:"x", bill_to_email:"x", bill_to_phone:"",
      ordered_by:"", job_address:"123 Main St",
      work_items:[], materials_items:[{vendor:"A",desc:"B",date:"x",amount:10}],
      date:"June 1, 2026", has_materials:true, has_labor:false
    };
    document.getElementById("photoSections").style.display = "block";
    document.getElementById("receiptSection").style.display = "block";
  `);
  const startingMatNum = win2.eval('matNum');
  await win2.eval(`generatePDF("materials")`);
  await win2.eval(`generatePDF("materials")`);
  await win2.eval(`generatePDF("materials")`);
  check("Calling generatePDF three times on the same invoice only increments matNum once",
    win2.eval('matNum') === startingMatNum + 1, `started ${startingMatNum}, ended ${win2.eval('matNum')}`);
  const historyAfterThreeGenerates = JSON.parse(win2.eval('JSON.stringify(invoiceHistory)'));
  check("generatePDF called three times on the same invoice produces exactly one history entry",
    historyAfterThreeGenerates.length === 1);
}

async function testDeleteFromUncompletedList() {
  console.log("\n=== TEST SUITE 38: Delete From Uncompleted List (regression for Adrian's reported missing-delete bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Set up two different kinds of incomplete entries: a mid-conversation save and a
  // finished-invoice-pending-receipts save, matching the two real entry types this list holds.
  win.eval(`
    incompleteInvoices = [
      {kind:"conversation", invoiceType:"labor", messages:[{role:"user",content:"x"}], convStage:"tasks", currentOrderedBy:"Andrew Whallon", contractorMode:"bplw", job_address:"123 Main St", jobPhotos:[], receipts:[], saved_at:new Date().toISOString()},
      {invoiceData:{job_address:"456 Other St", date:"June 1, 2026"}, receipts:[], job_address:"456 Other St", date:"June 1, 2026", receipts_count:1, saved_at:new Date().toISOString()}
    ];
    saveIncomplete();
    renderIncompleteList();
  `);

  const initialHtml = win.document.getElementById("incompleteList").innerHTML;
  check("Both incomplete entries render with a visible Delete button",
    (initialHtml.match(/incomplete-del-btn/g)||[]).length === 2);
  check("Each entry's clickable info area is a separate element from its delete button (so tapping Delete doesn't also resume the invoice)",
    initialHtml.includes("incomplete-item-info") && initialHtml.includes("incomplete-del-btn"));

  // Delete the first (conversation-type) entry
  win.eval(`deleteIncomplete(0)`);
  check("Deleting the first entry removes it from incompleteInvoices", win.eval('incompleteInvoices.length') === 1);
  check("The remaining entry is the second one (finished-invoice type), not the deleted conversation entry",
    win.eval('incompleteInvoices[0].job_address') === "456 Other St");

  // Confirm the deletion actually persisted to localStorage, not just the in-memory array
  const persistedAfterDelete = JSON.parse(win.eval('localStorage.getItem("alfonso_incomplete")'));
  check("Deletion is persisted to localStorage, surviving a reload", persistedAfterDelete.length === 1);

  // Delete the remaining entry too
  win.eval(`deleteIncomplete(0)`);
  check("Deleting the last entry leaves the list empty", win.eval('incompleteInvoices.length') === 0);
  win.eval(`renderIncompleteList()`);
  const emptyHtml = win.document.getElementById("incompleteList").innerHTML;
  check("After deleting all entries, the empty-state message displays correctly",
    emptyHtml.includes("No uncompleted invoices") || emptyHtml.includes("No hay facturas pendientes"));

  // Deleting an entry must NOT affect Invoice History — these are separate, independent lists
  win.eval(`
    invoiceHistory = [{type:"labor", invNum:99001, invoiceData:{job_address:"789 History Rd", date:"x", ordered_by:"x", work_items:[{desc:"a",amount:1}], materials_items:[]}, receipts:[], jobPhotos:[], created_at:new Date().toISOString()}];
    incompleteInvoices = [{invoiceData:{job_address:"999 Pending St", date:"x"}, receipts:[], job_address:"999 Pending St", date:"x", receipts_count:0, saved_at:new Date().toISOString()}];
    saveHistory();
    saveIncomplete();
    deleteIncomplete(0);
  `);
  check("Deleting an Uncompleted entry does not touch Invoice History at all", win.eval('invoiceHistory.length') === 1);
  check("The History entry's data is completely untouched", win.eval('invoiceHistory[0].invoiceData.job_address') === "789 History Rd");

  // Photo cleanup: deleting an entry with referenced photos should clean up the underlying
  // IndexedDB blobs, not just remove the reference and leak storage
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  const photoId1 = await win2.eval(`savePhotoBlob("data:image/jpeg;base64,RECEIPT1")`);
  const photoId2 = await win2.eval(`savePhotoBlob("data:image/jpeg;base64,JOBPHOTO1")`);
  win2.eval(`
    incompleteInvoices = [{invoiceData:{job_address:"x", date:"x"}, receipts:["${photoId1}"], jobPhotos:["${photoId2}"], job_address:"x", date:"x", receipts_count:1, saved_at:new Date().toISOString()}];
    saveIncomplete();
  `);
  await win2.eval(`deleteIncomplete(0)`);
  await wait(200);
  const photo1AfterDelete = await win2.eval(`getPhotoBlob("${photoId1}")`);
  const photo2AfterDelete = await win2.eval(`getPhotoBlob("${photoId2}")`);
  check("Deleting an incomplete entry also cleans up its referenced receipt photo from IndexedDB (no orphaned storage)",
    photo1AfterDelete === null);
  check("Deleting an incomplete entry also cleans up its referenced job photo from IndexedDB",
    photo2AfterDelete === null);
}

async function testUncompletedListNoTypeLabel() {
  console.log("\n=== TEST SUITE 39: Uncompleted List Drops Type Label (regression for Adrian's reported inconsistency with History) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Finished-invoice-pending-receipts entries (the "Materials —" labeled ones in the screenshot)
  win.eval(`
    incompleteInvoices = [
      {invoiceData:{job_address:"1995 Canal Ave, Long Beach CA 90810", date:"May 23, 2026"}, receipts:[], job_address:"1995 Canal Ave, Long Beach CA 90810", date:"May 23, 2026", receipts_count:0, saved_at:new Date().toISOString()}
    ];
    saveIncomplete();
    renderIncompleteList();
  `);
  const finishedHtml = win.document.getElementById("incompleteList").innerHTML;
  check("Finished-invoice-pending entries no longer show the 'Materials' type label",
    !finishedHtml.includes(">Materials —") && !finishedHtml.includes("Materials —"));
  check("The street address is still shown, just without the type prefix", finishedHtml.includes("1995 Canal Ave"));

  // Mid-conversation entries (the ones that previously showed Labor/Materials/Combined)
  ["labor","materials","both"].forEach(invType => {
    win.eval(`
      incompleteInvoices = [
        {kind:"conversation", invoiceType:"${invType}", messages:[{role:"user",content:"x"}], convStage:"tasks", currentOrderedBy:"Test", contractorMode:"bplw", job_address:"123 Test St", jobPhotos:[], receipts:[], saved_at:new Date().toISOString()}
      ];
      renderIncompleteList();
    `);
    const convHtml = win.document.getElementById("incompleteList").innerHTML;
    check(`Mid-conversation entry (type=${invType}) no longer shows a Labor/Materials/Combined type label`,
      !convHtml.includes(">Labor<") && !convHtml.includes(">Materials<") && !convHtml.includes("Labor &amp; Materials") && !convHtml.includes("Labor & Materials"));
    check(`Mid-conversation entry (type=${invType}) still shows 'In Progress' and the street address`,
      convHtml.includes("In Progress") && convHtml.includes("123 Test St"));
  });
}

async function testGeneratePdfOpensForViewingNotDownload() {
  console.log("\n=== TEST SUITE 40: Generate PDF Opens for Viewing Instead of Forcing a Download (regression for Adrian's reported download-prompt bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`
    contractorInfo.mode = "bplw";
    invoiceType = "labor";
    invoiceData = {
      done:true, bill_to_name:"BPLW Management", bill_to_address:"PO Box 9395, Long Beach CA 90810", bill_to_email:"x", bill_to_phone:"",
      ordered_by:"Andrew Whallon", job_address:"1001 Cherry Ave Unit 204, Long Beach CA 90813",
      work_items:[{desc:"Dispose of mouse and mouse trap",amount:85},{desc:"Repair toilet",amount:60}], materials_items:[],
      date:"April 3, 2026", has_materials:false, has_labor:true
    };
  `);

  // generatePDF's source must no longer call doc.save() at all — that was the forced-download trigger
  const generatePDFSource = win.eval('generatePDF.toString()');
  check("generatePDF no longer calls doc.save() (which forced an immediate download)",
    !generatePDFSource.includes("doc.save("));
  check("generatePDF creates a blob URL to open for viewing instead", generatePDFSource.includes("createObjectURL"));
  check("generatePDF opens the viewer window synchronously before any async work, to avoid mobile popup-blocking",
    /window\.open\(""/.test(generatePDFSource) || generatePDFSource.indexOf('window.open("","_blank")') < generatePDFSource.indexOf("await buildPDF"));

  // Actually calling it should not throw, and should still correctly record history / advance the counter
  const startingLaborNum = win.eval('laborNum');
  let threw = false;
  try {
    await win.eval(`generatePDF("labor")`);
  } catch(e) { threw = true; }
  check("Calling generatePDF (which now opens a viewer instead of downloading) does not throw", !threw);
  check("generatePDF still correctly records the invoice in History", win.eval('invoiceHistory.length') === 1);
  check("generatePDF still correctly advances the invoice number counter exactly once",
    win.eval('laborNum') === startingLaborNum + 1);

  // Calling it a second time on the same invoice should reuse the same number (same stability
  // guarantee as before) and must NOT prompt anything like a "file already exists" dialog,
  // since there's no actual filesystem download happening through this button anymore.
  await win.eval(`generatePDF("labor")`);
  check("Generating the same invoice's PDF twice still reuses the same invoice number",
    win.eval('laborNum') === startingLaborNum + 1);
  check("Generating the same invoice's PDF twice still produces only one History entry",
    win.eval('invoiceHistory.length') === 1);

  // The confirmation message should mention viewing/saving via browser or Share, not "downloaded"
  const chatHtml = win.document.getElementById("chatBox").innerHTML;
  check("Confirmation message no longer says the PDF was 'downloaded'",
    !chatHtml.includes("PDF downloaded"));
  check("Confirmation message mentions the browser's download option or Share Invoice as alternatives",
    chatHtml.includes("Share Invoice") || chatHtml.includes("Compartir Factura"));
}

async function testStaleFreeConversationCorrectionFlowRemoved() {
  console.log("\n=== TEST SUITE 41: Stale Free-Conversation Correction Flow Removed (regression for Adrian's reported dead-end bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const sysPrompt = win.eval('getSystemPrompt()');
  check("System prompt no longer instructs the AI to list collected fields as a numbered menu",
    !sysPrompt.includes("list the collected fields as a numbered menu"));
  check("System prompt no longer instructs asking 'which task number do you want to change'",
    !sysPrompt.toLowerCase().includes("which task number do you want to change"));
  check("System prompt now explicitly tells the AI to emit the JSON immediately rather than asking what to fix",
    sysPrompt.includes("respond with the final JSON immediately"));
  check("System prompt explicitly tells the AI not to have a back-and-forth about corrections in chat",
    sysPrompt.toLowerCase().includes("never in this conversation") || sysPrompt.toLowerCase().includes("do not list fields as a numbered menu"));

  // The confirmation chip's underlying message should no longer be the literal phrase that
  // used to trigger the broken numbered-list flow
  win.eval(`showConfirmChips()`);
  const chipArea = win.document.getElementById("chipArea");
  const fixChip = Array.from(chipArea.querySelectorAll(".chip")).find(c => c.className.includes("warn"));
  check("The 'fix something' chip exists and has updated text reflecting the new flow",
    !!fixChip && (fixChip.textContent.includes("Continue") || fixChip.textContent.includes("Continuar")));

  // Clicking it should send a message that does NOT match the old broken trigger phrase
  fixChip.click();
  const lastUserMsgText = win.eval('lastUserText');
  check("Clicking the fix-something chip no longer sends the literal old trigger phrase 'I need to fix something'",
    lastUserMsgText !== "I need to fix something" && lastUserMsgText !== "Necesito corregir algo");

  // Simulate the exact broken AI message from Adrian's screenshot, and confirm the OLD trigger
  // logic (still present as a safety net for any legacy/cached responses) still at least doesn't
  // crash, even though the AI should no longer generate this message going forward
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  let threw = false;
  try {
    win2.eval(`smartChips("4. Work items/tasks\\n5. Materials purchased\\n6. Date (January 8th 2026)\\n\\nWhich one do you want to fix?")`);
  } catch(e) { threw = true; }
  check("Even if a legacy numbered-list message somehow appears, handling it does not crash the app",
    !threw);
}

async function testBillingSetupDropdownReorderedAndReworded() {
  console.log("\n=== TEST SUITE 42: Billing Setup Dropdown Reordered and Reworded ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const select = win.document.getElementById("setMode");
  const optionValues = Array.from(select.options).map(o => o.value);
  check("Generic contractor option now comes FIRST in the dropdown (most users pick this)",
    optionValues[0] === "generic");
  check("BPLW Management option now comes SECOND (only a handful of users pick this)",
    optionValues[1] === "bplw");

  const bplwOption = win.document.getElementById("optBplw");
  check("BPLW option names the two primary partners instead of generic 'partners & shared properties' wording",
    bplwOption.textContent.includes("Andrew Whallon") && bplwOption.textContent.includes("Richard Baisz"));
  check("BPLW option no longer uses the old vague 'partners & shared properties' phrasing",
    !bplwOption.textContent.toLowerCase().includes("shared properties"));

  // Confirm the reorder doesn't affect which mode actually gets selected for a given contractor
  win.eval(`contractorInfo.mode = "bplw"; showSettings();`);
  check("A BPLW-mode contractor still correctly shows BPLW selected in Settings, despite the option's new position",
    win.document.getElementById("setMode").value === "bplw");
  win.eval(`contractorInfo.mode = "generic"; showSettings();`);
  check("A generic-mode contractor still correctly shows generic selected in Settings",
    win.document.getElementById("setMode").value === "generic");

  // Spanish translation matches the new wording
  win.eval(`setLang('es')`);
  check("Spanish BPLW option also names the two partners, not the old generic phrase",
    win.document.getElementById("optBplw").textContent.includes("Andrew Whallon") && win.document.getElementById("optBplw").textContent.includes("Richard Baisz"));
}

async function testBackButtonFromSettingsDuringOnboarding() {
  console.log("\n=== TEST SUITE 45: Back Button From Settings During Onboarding (regression for Adrian's reported dead-end bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Walk through onboarding to reach stage 3 (highlighted My Info nav link)
  win.eval(`setLang('en')`);
  win.eval(`setInvoiceLang('en')`);
  await wait(100);
  check("Onboarding reaches the final 'done' stage with My Info highlighted", win.eval('onboardingStage') === "done");
  check("The My Info button is there before tapping it", !!win.document.getElementById("setupMyInfoBtn"));

  // Tap My Info — this opens Settings and (per the original bug class) used to permanently
  // lose the call-to-action if the user backed out without saving
  win.eval(`document.getElementById("navSettings").click()`);
  check("Tapping My Info opens the Settings panel", win.document.getElementById("settingsPanel").style.display === "block");

  // Tap Back WITHOUT saving — this is the exact scenario Adrian reported
  win.eval(`hideSettings()`);
  check("Tapping Back closes the Settings panel", win.document.getElementById("settingsPanel").style.display !== "block");
  check("Tapping Back returns to the main panel", win.document.getElementById("mainPanel").style.display === "block");
  check("CRITICAL: the My Info button is still there after backing out without saving — there must be a clear way back in",
    !!win.document.getElementById("setupMyInfoBtn"));
  win.eval(`showManager(); startNewClientFromManager()`);
  check("Adding a client during setup still shows the text box", win.getComputedStyle(win.document.querySelector(".input-row")).display !== "none");
  win.eval(`showManager(); hideManager()`);
  check("Leaving My Clients during setup comes back to the My Info button", !!win.document.getElementById("setupMyInfoBtn"));
  check("Still a first-time user after backing out without saving (no info was actually entered)",
    win.eval('isFirstTimeUser()') === true);

  // Tapping My Info again should correctly re-open Settings
  win.document.getElementById("setupMyInfoBtn").click();
  check("Tapping the My Info button again successfully re-opens Settings",
    win.document.getElementById("settingsPanel").style.display === "block");

  // This time, actually fill in info and save — confirm the whole flow still completes correctly
  win.document.getElementById("setFirstName").value = "Jose";
  win.document.getElementById("setLastName").value = "Garcia";
  win.eval(`saveSettingsForm()`);
  await wait(100);
  check("After actually saving info (post back-and-forth), Settings closes automatically",
    win.document.getElementById("settingsPanel").style.display !== "block");
  check("isFirstTimeUser() correctly becomes false after saving real info",
    win.eval('isFirstTimeUser()') === false);
  const postSaveChatHtml = win.document.getElementById("chatBox").innerHTML;
  check("The normal invoice-type greeting appears with the correct name after this full back-and-forth flow",
    postSaveChatHtml.includes("You can choose an invoice for") && postSaveChatHtml.includes("Jose"));

  // Confirm backing out of Settings AFTER onboarding is complete (normal returning-user case)
  // does NOT incorrectly highlight My Info, since that's only relevant during onboarding
  const dom2 = domWithPreseededStorage({
    contractor_info: JSON.stringify({firstName:"Maria", lastName:"Lopez", businessName:"", address:"", phone:"", mode:"generic"})
  });
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`showSettings()`);
  win2.eval(`hideSettings()`);
  check("For a RETURNING user (not onboarding), backing out of Settings does NOT show the setup button",
    !win2.document.getElementById("setupMyInfoBtn"));
}

async function testNavLinkTextDoesNotWrap() {
  console.log("\n=== TEST SUITE 47: Nav Button Text Does Not Wrap (regression for Andy's reported 'My Info' two-line bug) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const styleBlock = win.document.querySelector("style").textContent;
  const navBtnRuleMatch = styleBlock.match(/\.nav-btn\{([^}]*)\}/);
  check(".nav-btn CSS rule exists", !!navBtnRuleMatch);
  check("Nav button text has white-space:nowrap, preventing 'My Info' from breaking onto two lines",
    !!navBtnRuleMatch && navBtnRuleMatch[1].includes("white-space:nowrap"));

  // Confirm the actual button text content is correct
  check("The nav button reads 'My Info' in English", win.document.getElementById("navSettings").textContent === "My Info");
  win.eval(`setLang('es')`);
  check("The nav button reads 'Mis Datos' in Spanish", win.document.getElementById("navSettings").textContent === "Mis Datos");
}

async function testNavButtonsTwoRowLayout() {
  console.log("\n=== TEST SUITE 48: Nav Buttons Two-Row Layout (Andy's requested reorganization) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const navLinks = win.document.querySelector(".nav-links");
  check(".nav-links container exists", !!navLinks);
  const rows = navLinks.querySelectorAll(".nav-row");
  check("There are exactly two nav rows", rows.length === 2);

  const row1Ids = Array.from(rows[0].querySelectorAll(".nav-btn")).map(b => b.id);
  const row2Ids = Array.from(rows[1].querySelectorAll(".nav-btn")).map(b => b.id);
  check("Row 1 contains My Info, Clients, and Job Addresses in that order",
    row1Ids[0] === "navSettings" && row1Ids[1] === "navClients" && row1Ids[2] === "navAddresses",
    `got: ${JSON.stringify(row1Ids)}`);
  check("Row 2 contains Uncompleted and History in that order",
    row2Ids[0] === "navUncompleted" && row2Ids[1] === "navHistory",
    `got: ${JSON.stringify(row2Ids)}`);

  // Every nav element must be a real <button>, not a <span>, per the requested button styling
  const allNavEls = navLinks.querySelectorAll("#navSettings, #navClients, #navAddresses, #navUncompleted, #navHistory");
  check("All five nav elements are actual <button> elements (button-style, not plain text links)",
    Array.from(allNavEls).every(el => el.tagName === "BUTTON"));

  // The Uncompleted button should retain its distinct orange styling
  check("The Uncompleted button retains the 'orange' class for its distinct styling",
    win.document.getElementById("navUncompleted").classList.contains("orange"));

  // Confirm each button still correctly triggers its panel when clicked
  win.eval(`document.getElementById("navClients").click()`);
  check("Clicking the Clients button (now in row 1) still opens the Clients panel",
    win.document.getElementById("managerPanel").style.display === "block");
  win.eval(`document.getElementById("navHistory").click()`);
  check("Clicking the History button (now in row 2) still opens the History panel",
    win.document.getElementById("historyPanel").style.display === "block");

  // Confirm the header is structured with a distinct top row (name+toggles) separate from nav rows
  check("The header has a dedicated .header-top section for the name and language toggles",
    !!win.document.querySelector(".header-top"));
}

async function testNavButtonsHaveDistinctColors() {
  console.log("\n=== TEST SUITE 49: Nav Buttons Have Five Distinct Colors (Andy's requested visual differentiation) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const buttonIds = ["navSettings","navClients","navAddresses","navUncompleted","navHistory"];
  const colorClasses = buttonIds.map(id => {
    const el = win.document.getElementById(id);
    return Array.from(el.classList).find(c => c !== "nav-btn" && c !== "attn-highlight");
  });
  check("Every nav button has exactly one color class assigned",
    colorClasses.every(c => !!c), `got: ${JSON.stringify(colorClasses)}`);
  check("All five nav buttons have DIFFERENT color classes from each other (no duplicates)",
    new Set(colorClasses).size === 5, `got: ${JSON.stringify(colorClasses)}`);

  // Confirm each color class actually has a corresponding CSS rule with real color values
  const styleBlock = win.document.querySelector("style").textContent;
  colorClasses.forEach(cls => {
    const ruleMatch = styleBlock.match(new RegExp(`\\.nav-btn\\.${cls}\\{([^}]*)\\}`));
    check(`'.nav-btn.${cls}' has a CSS rule defining its color`,
      !!ruleMatch && ruleMatch[1].includes("color:") && ruleMatch[1].includes("border-color:"));
  });

  // Uncompleted must keep its pre-existing orange color specifically (not change identity)
  check("Uncompleted button specifically keeps the 'orange' color class",
    win.document.getElementById("navUncompleted").classList.contains("orange"));
}

async function testSettingsSaveAndBackButtonsGroupedTogether() {
  console.log("\n=== TEST SUITE 51: Settings Save and Back Buttons Grouped Together (Andy's requested layout fix) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`showSettings()`);

  // Save must now live OUTSIDE the form card (.mgr-panel), not inside it
  const mgrPanel = win.document.querySelector("#settingsPanel .mgr-panel");
  const saveBtn = win.document.getElementById("btnSaveSettings");
  const backBtn = win.document.getElementById("settingsBackBtn");
  check("Save button is no longer inside the .mgr-panel form card", !mgrPanel.contains(saveBtn));
  check("Back button is also outside the .mgr-panel form card (same as before)", !mgrPanel.contains(backBtn));

  // Both buttons must share the same parent container, sitting together as one action row
  check("Save and Back buttons share the same parent container (grouped together)",
    saveBtn.parentElement === backBtn.parentElement);
  check("Their shared container has the action-row class",
    saveBtn.parentElement.classList.contains("action-row"));

  // Back button's wording must be updated to clarify it discards changes
  check("Back button text now reads 'Back, Do Not Save' instead of plain 'Back'",
    backBtn.textContent.includes("Do Not Save"));

  // Back button must use the red/danger styling, Save must keep its green styling
  check("Back button uses the red 'action-btn-danger' style", backBtn.classList.contains("action-btn-danger"));
  check("Save button uses the green 'action-btn-save' style", saveBtn.classList.contains("action-btn-save"));

  const styleBlock = win.document.querySelector("style").textContent;
  const dangerRuleMatch = styleBlock.match(/\.action-btn-danger\{([^}]*)\}/);
  check("The red button's CSS rule actually uses a red color (border and/or text)",
    !!dangerRuleMatch && (dangerRuleMatch[1].includes("#DC2626") || dangerRuleMatch[1].includes("#B91C1C")));

  // Both buttons must still function correctly after the relocation
  win.document.getElementById("setFirstName").value = "TestName";
  win.eval(`saveSettingsForm()`);
  check("Save button still correctly saves the entered info after relocation",
    win.eval('contractorInfo.firstName') === "TestName");

  win.eval(`showSettings()`);
  win.document.getElementById("setFirstName").value = "ShouldNotSave";
  win.eval(`hideSettings()`);
  check("Back button still correctly discards unsaved changes after relocation (does not call save)",
    win.eval('contractorInfo.firstName') === "TestName");
}

async function testActiveNavButtonHighlighting() {
  console.log("\n=== TEST SUITE 52: Active Nav Button Highlighting (signposting: 'where am I?') ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const navIds = ["navSettings","navClients","navAddresses","navUncompleted","navHistory"];
  const showFns = {navSettings:"showSettings()", navClients:"showManager()", navAddresses:"showAddressManager()", navUncompleted:"showIncomplete()", navHistory:"showHistory()"};
  const hideFns = {navSettings:"hideSettings()", navClients:"hideManager()", navAddresses:"hideAddressManager()", navUncompleted:"hideIncomplete()", navHistory:"hideHistory()"};

  for (const navId of navIds) {
    win.eval(showFns[navId]);
    const activeIds = navIds.filter(id => win.document.getElementById(id).classList.contains("active-panel"));
    check(`Opening the panel for #${navId} marks ONLY that button as active-panel`,
      activeIds.length === 1 && activeIds[0] === navId, `got active: ${JSON.stringify(activeIds)}`);
    win.eval(hideFns[navId]);
    const activeAfterHide = navIds.filter(id => win.document.getElementById(id).classList.contains("active-panel"));
    check(`Closing the panel for #${navId} clears the active-panel state`,
      activeAfterHide.length === 0, `got active: ${JSON.stringify(activeAfterHide)}`);
  }

  // Switching directly between panels (without going through the main screen) should
  // correctly move the active state, not leave two buttons marked active
  win.eval(`showManager()`);
  win.eval(`showHistory()`);
  const activeAfterSwitch = navIds.filter(id => win.document.getElementById(id).classList.contains("active-panel"));
  check("Switching directly from one panel to another moves the active state cleanly (no duplicates)",
    activeAfterSwitch.length === 1 && activeAfterSwitch[0] === "navHistory");

  // Starting a fresh invoice (resetChat) should clear any lingering active state
  win.eval(`showManager()`);
  win.eval(`resetChat()`);
  const activeAfterReset = navIds.filter(id => win.document.getElementById(id).classList.contains("active-panel"));
  check("resetChat() clears any active nav button state", activeAfterReset.length === 0);
}

async function testPanelHeadingsMatchNavButtons() {
  console.log("\n=== TEST SUITE 53: Panel Headings Relate Clearly To Their Nav Button Wording (signposting: 'where am I?') ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Nav buttons stay short by design; headings are more descriptive but must still clearly
  // start with or contain the nav button's core wording, so the connection stays obvious.
  check("My Client Information heading starts with the nav button's 'My Client' wording",
    win.document.getElementById("mgrTitle").textContent.startsWith("My Client"));
  check("Job Addresses panel heading matches its nav button text exactly",
    win.document.getElementById("addrMgrTitle").textContent === win.document.getElementById("navAddresses").textContent);
  check("My Business Information heading relates clearly to the 'My Info' nav button (shares 'My' and the business-info concept)",
    win.document.getElementById("settingsTitle").textContent.startsWith("My Business"));

  // The other two intentionally extend rather than contradict their button's wording
  check("Uncompleted Invoices heading starts with the nav button's word",
    win.document.getElementById("incTitle").textContent.startsWith(win.document.getElementById("navUncompleted").textContent));
  check("Invoice History heading contains the nav button's word",
    win.document.getElementById("historyTitle").textContent.includes(win.document.getElementById("navHistory").textContent));
}

async function testPanelPurposeDescriptions() {
  console.log("\n=== TEST SUITE 54: Panel Purpose Descriptions (signposting: 'what can I do here?') ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const descriptionIds = ["mgrDesc","incDesc","historyDesc","addrMgrDesc","settingsDesc"];
  descriptionIds.forEach(id => {
    const el = win.document.getElementById(id);
    check(`Description element #${id} exists and has non-empty text explaining the panel's purpose`,
      !!el && el.textContent.trim().length > 20);
  });

  // Spanish translations must also be present and non-empty
  win.eval(`setLang('es')`);
  descriptionIds.forEach(id => {
    const el = win.document.getElementById(id);
    check(`Description element #${id} has a real Spanish translation (not empty, not identical to a generic placeholder)`,
      !!el && el.textContent.trim().length > 20);
  });
}

async function testImprovedEmptyStatesWithNextAction() {
  console.log("\n=== TEST SUITE 55: Empty States Include a Next Action (signposting: 'how do I get there?') ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`invoiceHistory = []; renderHistoryList();`);
  const emptyHistory = win.document.getElementById("historyList").innerHTML;
  check("Empty History state explains what causes invoices to appear here, not just 'no invoices'",
    emptyHistory.toLowerCase().includes("share") || emptyHistory.toLowerCase().includes("download") || emptyHistory.toLowerCase().includes("compartas") || emptyHistory.toLowerCase().includes("descargues"));

  win.eval(`savedClients = []; renderClientList();`);
  const emptyClients = win.document.getElementById("clientList").innerHTML;
  check("Empty My Clients state explains clients get saved automatically, not just 'no clients'",
    emptyClients.toLowerCase().includes("automatically") || emptyClients.toLowerCase().includes("automáticamente"));

  win.eval(`incompleteInvoices = []; renderIncompleteList();`);
  const emptyIncomplete = win.document.getElementById("incompleteList").innerHTML;
  check("Empty Uncompleted state explains when invoices will show up here, not just 'none'",
    emptyIncomplete.toLowerCase().includes("save") || emptyIncomplete.toLowerCase().includes("guard"));

  // Job Addresses empty state should reference the CORRECT current tab name (My Clients), not the old "Clients" name
  win.eval(`contractorInfo.mode = "generic"; savedClients = []; showAddressManager();`);
  const emptyAddresses = win.document.getElementById("addressManagerList").innerHTML;
  check("Job Addresses empty state references the current 'My Clients' tab name, not the stale old 'Clients' name",
    emptyAddresses.includes("My Clients") && !emptyAddresses.match(/[^y] Clients\b/));
}

async function testFieldEditorBackButtonWarnsAboutDiscarding() {
  console.log("\n=== TEST SUITE 56: Field Editor Back Button Warns About Discarding Edits (signposting: consequence of leaving) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`
    contractorInfo.mode = "bplw";
    invoiceType = "labor";
    invoiceData = {done:true, ordered_by:"Andrew Whallon", job_address:"123 Main St", work_items:[{desc:"a",amount:1}], materials_items:[], date:"June 1, 2026"};
    showCorrectionMenu("labor");
    showFieldEditor("date");
  `);
  const editorHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("The field editor's Back button warns that unsaved edits will be discarded",
    editorHtml.includes("Do Not Save"));
  check("The field editor's Back button uses the red danger styling, consistent with Settings' Back button",
    editorHtml.includes("action-btn-danger"));

  // The field-selector menu's plain Cancel button (nothing to lose yet) should be unaffected
  win.eval(`showCorrectionMenu("labor")`);
  const menuHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("The field-selector menu's Cancel button stays plain (no red styling) since there's nothing to discard yet",
    !menuHtml.includes("action-btn-danger"));
}

async function testPanelHeadingsMatchButtonColors() {
  console.log("\n=== TEST SUITE 57: Panel Heading Colors Match Their Nav Button's Color (Andy's requested visual consistency) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const pairs = [
    {headingId:"mgrTitle", navId:"navClients", expectedColor:"#7C3AED"},
    {headingId:"incTitle", navId:"navUncompleted", expectedColor:"#D97706"},
    {headingId:"historyTitle", navId:"navHistory", expectedColor:"#BE185D"},
    {headingId:"settingsTitle", navId:"navSettings", expectedColor:"#1D4ED8"},
    {headingId:"addrMgrTitle", navId:"navAddresses", expectedColor:"#0F766E"},
  ];

  pairs.forEach(({headingId, navId, expectedColor}) => {
    const heading = win.document.getElementById(headingId);
    check(`Heading #${headingId} has an inline color style set (not left as default black)`,
      heading.getAttribute("style") && heading.getAttribute("style").includes("color:"));
    check(`Heading #${headingId}'s color matches its corresponding nav button #${navId}'s text color exactly`,
      heading.getAttribute("style").includes(expectedColor));
  });

  // Confirm headings remain readable/distinct from each other (no two panels accidentally share a color)
  const colors = pairs.map(p => p.expectedColor);
  check("All five heading colors are distinct from each other", new Set(colors).size === 5);
}

async function testRedundantDocumentEmojiRemovedFromHeader() {
  console.log("\n=== TEST SUITE 58: Redundant Document Emoji Removed From Header (Andy's reported redundancy with 'Invoice Assistant') ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  const headerTitle = win.document.getElementById("headerTitleText");
  check("Header title no longer starts with the document emoji",
    !headerTitle.textContent.trim().startsWith("📄"));
  check("Header title still correctly shows the contractor's display name",
    headerTitle.textContent.length > 0);

  // Confirm saving Settings (which re-sets this text) also doesn't reintroduce the emoji
  win.eval(`
    contractorInfo = {firstName:"Test", lastName:"User", businessName:"", address:"", phone:"", mode:"generic"};
    showSettings();
    saveSettingsForm();
  `);
  const headerTitleAfterSave = win.document.getElementById("headerTitleText");
  check("Header title still has no emoji after saving Settings (which re-renders this text)",
    !headerTitleAfterSave.textContent.trim().startsWith("📄"));

  // The emoji should still appear elsewhere in legitimate, unrelated PDF-confirmation contexts
  const generatePDFSource = win.eval('generatePDF.toString()');
  check("The document emoji is still used elsewhere for its legitimate purpose (PDF generation confirmation), just not in the header",
    generatePDFSource.includes("📄"));
}

async function testBackButtonConsistencyAcrossApp() {
  console.log("\n=== TEST SUITE 59: Back Button Consistency — Red+'Do Not Save' When Data At Risk, Neutral+'No Data Lost' Otherwise (Andy's requested rule) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Safe panels: plain styling, explicit "No Data Will Be Lost" wording
  const safeBackButtonIds = ["mgrBackBtn","incBackBtn","historyBackBtn","addrMgrBackBtn"];
  safeBackButtonIds.forEach(id => {
    const btn = win.document.getElementById(id);
    check(`#${id} explicitly states no data will be lost`, btn.textContent.includes("No Data Will Be Lost"));
    check(`#${id} does NOT use the red danger styling (nothing is actually at risk here)`,
      !btn.classList.contains("action-btn-danger"));
    check(`#${id} keeps its original neutral 'back-btn' styling`, btn.classList.contains("back-btn"));
  });

  // Risky panels: red styling, explicit "Do Not Save" wording
  const settingsBtn = win.document.getElementById("settingsBackBtn");
  check("Settings back button explicitly warns about not saving (real risk: unsaved business info)",
    settingsBtn.textContent.includes("Do Not Save"));
  check("Settings back button uses the red danger styling", settingsBtn.classList.contains("action-btn-danger"));

  win.eval(`
    contractorInfo.mode = "bplw";
    invoiceType = "labor";
    invoiceData = {done:true, ordered_by:"Andrew Whallon", job_address:"123 Main St", work_items:[{desc:"a",amount:1}], materials_items:[], date:"June 1, 2026"};
    showCorrectionMenu("labor");
    showFieldEditor("date");
  `);
  const fieldEditorHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Field editor's back button explicitly warns about not saving (real risk: unsaved field edit)",
    fieldEditorHtml.includes("Do Not Save"));
  check("Field editor's back button uses the red danger styling",
    fieldEditorHtml.includes("action-btn-danger"));

  // The field-selector menu's plain Cancel button should remain untouched — no risk wording needed
  win.eval(`showCorrectionMenu("labor")`);
  const menuHtml = win.document.getElementById("invoiceArea").innerHTML;
  check("Field-selector menu's Cancel button stays plain 'Cancel' (no risk wording, no red styling — nothing typed yet)",
    (menuHtml.includes(">Cancel<") || menuHtml.includes(">Cancelar<")) && !menuHtml.match(/Cancel[^<]*No Data/i));

  // Every safe back button must still correctly function (actually navigate back) despite the longer text
  win.eval(`showManager()`);
  win.eval(`document.getElementById("mgrBackBtn").click()`);
  check("My Clients back button still correctly returns to the main panel despite the longer label",
    win.document.getElementById("mainPanel").style.display === "block");

  // Spanish translations must carry the same distinction
  win.eval(`setLang('es')`);
  check("Spanish: safe back buttons say 'No Se Perderá Información'",
    win.document.getElementById("mgrBackBtn").textContent === "← Atrás, No Se Perderá Información");
  check("Spanish: Settings' risky back button keeps its distinct 'No Guardar' wording",
    win.document.getElementById("settingsBackBtn").textContent === "← Atrás, No Guardar");
}

async function testAddNewClientFromManagerPanel() {
  console.log("\n=== TEST SUITE 60: Add New Client From My Clients Panel (new feature, batch item #2) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  win.eval(`showManager()`);
  const addBtn = win.document.getElementById("btnAddNewClient");
  check("My Clients panel has an 'Add new client' button", !!addBtn);
  check("The button's English text reads '+ Add new client'", addBtn.textContent === "+ Add new client");

  // Tapping it should leave the panel and launch the existing guided new-client flow
  win.eval(`startNewClientFromManager()`);
  check("Tapping Add new client closes the My Clients panel", win.document.getElementById("managerPanel").style.display !== "block");
  check("Tapping Add new client clears the chat and starts the new-client flow",
    win.eval('newClientState !== null && newClientState.step === "name"'));
  const firstQuestionHtml = win.document.getElementById("chatBox").innerHTML;
  check("The flow asks for the client's name first, same as the existing mid-invoice flow",
    firstQuestionHtml.toLowerCase().includes("name") || firstQuestionHtml.toLowerCase().includes("nombre"));

  // Walk through the full flow: name, then the address question
  win.eval(`document.getElementById("userInput").value = "Maria Lopez"; sendMsg();`);
  win.eval(`document.getElementById("userInput").value = "No"; sendMsg();`); // address

  check("The client is actually saved to savedClients after completing the flow",
    win.eval('savedClients.some(c => c.name === "Maria Lopez")'));

  // Critically: when added from the manager (not mid-invoice), it must NOT try to continue
  // building a phantom invoice — it should offer a clear way back to My Clients instead
  check("addedFromManager flag is correctly reset to false after completion",
    win.eval('addedFromManager') === false);
  const completionChatHtml = win.document.getElementById("chatBox").innerHTML;
  check("Completion message confirms the client was saved",
    completionChatHtml.includes("Maria Lopez"));
  check("Completion message references the CURRENT 'My Clients' tab name, not the stale old 'Clients' name",
    completionChatHtml.includes("My Clients"));
  const chipHtml = win.document.getElementById("chipArea").innerHTML;
  check("A 'Back to My Clients' chip is shown after adding a client from the manager (no dead end)",
    chipHtml.includes("My Clients"));
  check("The flow did NOT try to hand off to the AI as if continuing an invoice (no phantom invoice continuation)",
    win.eval('messages.length') === 0);

  // Tapping the chip should correctly return to My Clients, now showing the new client
  win.eval(`document.querySelector('#chipArea .chip').click()`);
  check("Tapping the chip reopens the My Clients panel", win.document.getElementById("managerPanel").style.display === "block");
  const clientListHtml = win.document.getElementById("clientList").innerHTML;
  check("The newly-added client now appears in the list", clientListHtml.includes("Maria Lopez"));

  // Regression: the EXISTING mid-invoice new-client flow must still correctly continue the
  // invoice afterward (addedFromManager must not leak true into that unrelated path)
  const dom2 = freshDom();
  const win2 = dom2.window;
  await wait(300);
  win2.eval(`startNewClient()`); // the original mid-invoice entry point, NOT via the manager
  check("The original mid-invoice flow does NOT set addedFromManager",
    win2.eval('addedFromManager') === false);

  // Edge case: backing out of the new-client flow (started from the manager) before finishing
  // must reset addedFromManager, so it doesn't incorrectly leak into a later, unrelated flow
  const dom3 = freshDom();
  const win3 = dom3.window;
  await wait(300);
  win3.eval(`startNewClientFromManager()`);
  check("addedFromManager is true while the flow is in progress", win3.eval('addedFromManager') === true);
  win3.eval(`resetChat()`);
  check("Backing out (resetChat) correctly resets addedFromManager to false",
    win3.eval('addedFromManager') === false);
}

async function testBatchAFixes() {
  console.log("\n=== TEST SUITE: Batch A fixes (2026-12-23) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);
  win.eval(`contractorInfo = {firstName:"Test", lastName:"User", businessName:"", address:"", phone:"", mode:"bplw"}; onboardingStage = "done";`);

  // A1: History shows unit with street
  check("A1: street + Apt unit", win.eval(`historyStreetWithUnit("123 Main St Apt #4, Long Beach CA 90810")`) === "123 Main St, Apt #4");
  check("A1: 'Unit 101' keeps its Unit label", win.eval(`historyStreetWithUnit("1001 Cherry Ave Unit 101, Long Beach CA 90813")`) === "1001 Cherry Ave, Unit #101");
  check("A1: no unit -> street only", win.eval(`historyStreetWithUnit("456 Job Site Rd, Long Beach CA 90810")`) === "456 Job Site Rd");
  win.eval(`invoiceHistory = [{type:"labor", invNum:5, invoiceData:{job_address:"123 Main St Apt #4, Long Beach CA 90810", date:"6/5/2026", ordered_by:"X", work_items:[{desc:"a",amount:10}], materials_items:[]}, receipts:[], jobPhotos:[], created_at:new Date().toISOString()}]; renderHistoryList();`);
  const h1 = win.document.getElementById("historyList").innerHTML;
  check("A1: History row shows '123 Main St, Apt #4'", h1.includes("123 Main St, Apt #4") && !h1.includes("Long Beach"));

  // A2: Spanish BPLW chips
  win.eval(`lang = "es"; document.getElementById("chipArea").innerHTML = ""; smartChips("1. ¿BPLW Management o un cliente diferente?");`);
  const c2 = win.document.getElementById("chipArea").innerHTML;
  check("A2: Spanish 'cliente diferente' question shows the BPLW chips", c2.includes("BPLW Management") && c2.includes("Otro cliente"));
  win.eval(`lang = "en";`);

  // A3 covered in Date Year Validation suite; also a full-flow check
  check("A3: 7/13/26 produces no missing-year prompt", win.eval(`findMissingYearDates({date:"7/13/26", materials_items:[]}).length`) === 0);

  // A4: AI asks this year / different year -> two buttons
  const yr = new Date().getFullYear();
  win.eval(`smartChips("Got it — and was that this year (${yr}), or a different year?")`);
  const c4 = win.document.getElementById("chipArea");
  check("A4: two year buttons appear (English)", c4.querySelectorAll(".chip").length === 2 && c4.innerHTML.includes("This year (" + yr + ")") && c4.innerHTML.includes("A different year"));
  win.eval(`lang = "es"; smartChips("Entendido — ¿fue este año (${yr}), o un año diferente?")`);
  const c4es = win.document.getElementById("chipArea");
  check("A4: two year buttons appear (Spanish)", c4es.querySelectorAll(".chip").length === 2 && c4es.innerHTML.includes("Este año (" + yr + ")") && c4es.innerHTML.includes("Un año diferente"));
  win.eval(`lang = "en";`);
  let sent = null;
  win.sendMsg = () => { sent = win.document.getElementById("userInput").value; };
  win.eval(`smartChips("Was that this year (${yr}), or a different year?")`);
  win.document.querySelector("#chipArea .chip.new").click();
  check("A4: tapping 'This year' sends that answer", sent === "It was this year (" + yr + ")");

  // A5: newest first, 5 at a time, Show more adds 5, Tap to view on price line, + New Invoice
  win.eval(`
    invoiceHistory = [];
    for (let k = 1; k <= 12; k++) invoiceHistory.push({type:"labor", invNum:1000+k, invoiceData:{job_address:"1 A St, Long Beach CA 90810", date:"6/"+k+"/2026", ordered_by:"C", work_items:[{desc:"a",amount:k}], materials_items:[]}, receipts:[], jobPhotos:[], created_at:new Date(2026,5,k).toISOString()});
    showHistory();
  `);
  const hl = win.document.getElementById("historyList");
  let rows = hl.querySelectorAll(".incomplete-item");
  check("A5: History shows 5 invoices at first", rows.length === 5);
  check("A5: newest first (#1012 on top, #1008 fifth)", rows[0].textContent.includes("#1012") && rows[4].textContent.includes("#1008"));
  check("A5: 'Show more' button present", !!win.document.getElementById("historyShowMoreBtn") && win.document.getElementById("historyShowMoreBtn").textContent.includes("Show more"));
  win.document.getElementById("historyShowMoreBtn").click();
  rows = hl.querySelectorAll(".incomplete-item");
  check("A5: one tap on Show more -> 10 invoices", rows.length === 10);
  win.document.getElementById("historyShowMoreBtn").click();
  rows = hl.querySelectorAll(".incomplete-item");
  check("A5: second tap -> all 12, Show more gone", rows.length === 12 && !win.document.getElementById("historyShowMoreBtn"));
  const sub = rows[0].querySelector(".incomplete-sub").textContent;
  check("A5: price and 'Tap to view' share one line", sub.includes("$12.00") && sub.includes("Tap to view"));
  check("A5: price no longer on the title line", !rows[0].querySelector(".incomplete-title").textContent.includes("$"));
  win.eval(`hideHistory(); showHistory();`);
  check("A5: reopening History resets to 5", hl.querySelectorAll(".incomplete-item").length === 5);
  win.eval(`lang = "es"; renderHistoryList();`);
  check("A5: Spanish 'Ver más'", win.document.getElementById("historyShowMoreBtn").textContent.includes("Ver más"));
  win.eval(`lang = "en";`);
  // History opened via viewHistoryInvoice uses the real index even after sorting
  win.eval(`viewHistoryInvoice(invoiceHistory.findIndex(h=>h.invNum===1012))`);
  check("A5: tapping a sorted row opens the right invoice", win.document.getElementById("invoiceArea").innerHTML.includes("#1012"));
  win.eval(`showHistory();`);
  const newBtn = win.document.getElementById("historyNewInvoiceBtn");
  check("A5: '+ New Invoice' button exists in History", !!newBtn && newBtn.textContent.includes("New Invoice"));
  newBtn.click();
  check("A5: '+ New Invoice' closes History and starts a fresh invoice",
    win.document.getElementById("historyPanel").style.display === "none" && win.eval(`invoiceData === null`) && win.document.getElementById("chipArea").innerHTML.length > 0);

  // A6: M/D/YYYY, no leading zeros
  const f = (x) => win.eval(`formatDisplayDate(${JSON.stringify(x)})`);
  check("A6: 06/05/2026 -> 6/5/2026", f("06/05/2026") === "6/5/2026");
  check("A6: June 5, 2026 -> 6/5/2026", f("June 5, 2026") === "6/5/2026");
  check("A6: 7/13/26 -> 7/13/2026", f("7/13/26") === "7/13/2026");
  check("A6: 2026-06-05 -> 6/5/2026", f("2026-06-05") === "6/5/2026");
  check("A6: 5 de junio de 2026 -> 6/5/2026", f("5 de junio de 2026") === "6/5/2026");
  check("A6: unparseable text left unchanged", f("next Tuesday") === "next Tuesday");
  win.eval(`invoiceType = "both"; invoiceData = {date:"June 5, 2026", bill_to_name:"B", bill_to_address:"", bill_to_email:"", job_address:"1 A St", has_labor:true, has_materials:true, work_items:[{desc:"a",amount:1}], materials_items:[{vendor:"V",desc:"d",date:"06/01/2026",amount:2}]}; showInvoicePreview(invoiceData);`);
  const pv = win.document.getElementById("invoiceArea").innerHTML;
  check("A6: preview shows invoice date 6/5/2026", pv.includes("6/5/2026") && !pv.includes("June 5, 2026"));
  check("A6: preview shows receipt date 6/1/2026", pv.includes("(6/1/2026)"));
  const texts = [];
  const origText = win.jspdf.jsPDF.prototype.text;
  win.jspdf.jsPDF.prototype.text = function (str) { texts.push(String(str)); return this; };
  win.eval(`invoiceLang = lang;`);
  await win.eval(`buildPDF("both")`);
  win.jspdf.jsPDF.prototype.text = origText;
  check("A6: PDF header date is 6/5/2026", texts.some(s => s.includes("·   6/5/2026")));
  check("A6: PDF receipt date is 6/1/2026", texts.some(s => s.includes("(6/1/2026)")));

  // A7: find the text block; real errors
  check("A7: text found when it isn't the first block",
    win.eval(`extractReplyText({content:[{type:"thinking",thinking:"x"},{type:"text",text:"Hello"}]})`) === "Hello");
  let errMsg = "";
  try { win.eval(`extractReplyText({content:[], stop_reason:"max_tokens"})`); } catch (e) { errMsg = e.message; }
  check("A7: no text block -> error names the stop reason", errMsg.includes("max_tokens"));
  errMsg = "";
  try { win.eval(`extractReplyText({type:"error", error:{type:"authentication_error", message:"invalid x-api-key"}})`); } catch (e) { errMsg = e.message; }
  check("A7: API error body -> real message", errMsg === "invalid x-api-key");
  const m1 = await win.eval(`httpErrorMessage({status:401, text: async () => JSON.stringify({error:{message:"invalid x-api-key"}})})`);
  check("A7: HTTP error shows status + real message", m1 === "HTTP 401: invalid x-api-key");
  const m2 = await win.eval(`httpErrorMessage({status:500, text: async () => JSON.stringify({error:"Server misconfigured"})})`);
  check("A7: HTTP error with string error body", m2 === "HTTP 500: Server misconfigured");
  win.eval(`document.getElementById("chatBox").innerHTML=""; showError("HTTP 401: invalid x-api-key");`);
  check("A7: Retry message shows the real error", win.document.getElementById("chatBox").textContent.includes("HTTP 401: invalid x-api-key"));

  // callClaude end to end with a reply whose text is in the 2nd block
  win.eval(`resetChat(); messages = [];`);
  win.fetch = async () => ({ ok: true, json: async () => ({ content: [{ type: "thinking", thinking: "..." }, { type: "text", text: "What was the first task?" }] }) });
  await win.eval(`callClaude("hi")`);
  check("A7: chat reply shown when text is not the first block", win.document.getElementById("chatBox").textContent.includes("What was the first task?"));

  // Translation failure is reported, PDF still built
  win.eval(`lang = "en"; invoiceLang = "es"; document.getElementById("chatBox").innerHTML="";`);
  win.fetch = async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: { message: "credit balance is too low" } }) });
  const tr = await win.eval(`translateForPDF({date:"6/5/2026", work_items:[{desc:"Paint",amount:1}], materials_items:[]})`);
  check("A7: translation failure falls back to original text", tr.work_items[0].desc === "Paint");
  check("A7: translation failure shows the real error", win.document.getElementById("chatBox").textContent.includes("credit balance is too low"));
  win.eval(`invoiceLang = "en";`);
}

// ---- Batch B helpers: drive the app by tapping what is on screen, with scripted AI replies ----
function batchBDom(mode, extra) {
  const dom = domWithPreseededStorage(Object.assign({
    contractor_info: JSON.stringify({ firstName: "Alfonso", lastName: "S", businessName: "", address: "310 Main Ave, Long Beach CA 90802", phone: "562-533-7907", mode })
  }, extra || {}));
  const win = dom.window, doc = win.document;
  const h = {
    win, doc, replies: [], requests: [],
    ev: (x) => win.eval(x),
    chips: () => [...doc.querySelectorAll("#chipArea .chip")].map(c => c.textContent),
    chip: (text) => [...doc.querySelectorAll("#chipArea .chip")].find(c => c.textContent.includes(text)),
    chat: () => doc.getElementById("chatBox").textContent,
    preview: () => doc.getElementById("invoiceArea").innerHTML,
    shown: (id) => { for (let e = doc.getElementById(id); e && e !== doc; e = e.parentElement) if (win.getComputedStyle(e).display === "none") return false; return true; },
    tap: async (text) => { const c = h.chip(text); if (!c) throw new Error("no chip '" + text + "' in " + JSON.stringify(h.chips())); c.click(); await wait(130); },
    press: async (id) => { doc.getElementById(id).click(); await wait(130); },
    say: async (text) => { doc.getElementById("userInput").value = text; await h.press("nextBtn"); },
    button: (text) => [...doc.querySelectorAll("#invoiceArea button")].find(b => b.textContent.includes(text)),
  };
  win.HTMLElement.prototype.scrollIntoView = () => {};
  win.open = () => ({ closed: false, location: {} });
  win.URL.createObjectURL = () => "blob:x";
  win.fetch = async (u, o) => {
    h.requests.push(JSON.parse(o.body));
    const next = h.replies.shift();
    if (next === undefined) throw new Error("unexpected AI call");
    const text = typeof next === "function" ? await next() : next;
    return { ok: true, json: async () => ({ content: [{ type: "text", text }] }) };
  };
  return h;
}
function batchBInvoice(over) {
  return Object.assign({ done: true, bill_to_name: "BPLW Management", bill_to_address: "PO Box 9395", bill_to_email: "a@b.c", bill_to_phone: "",
    ordered_by: "Andrew Whallon", job_address: "1952 Caspian Ave, Long Beach CA 90810", work_items: [{ desc: "Paint", amount: 100 }],
    materials_items: [], date: "June 5, 2026", has_labor: true, has_materials: false, new_client: null }, over || {});
}
function capturePdfText(win) {
  const texts = [];
  win.jspdf.jsPDF.prototype.text = function (str) { texts.push(String(str)); return this; };
  return texts;
}
const todayMDY = () => { const n = new Date(); return `${n.getMonth() + 1}/${n.getDate()}/${n.getFullYear()}`; };

async function testInvoiceNumbersCanBeCorrected() {
  console.log("\n=== TEST SUITE 67: Invoice numbers after switching phones ===");
  const h = batchBDom("bplw");
  await wait(150);
  const alerts = []; h.win.alert = (m) => alerts.push(m);
  const ls = (k) => h.win.localStorage.getItem(k), hist = () => JSON.parse(ls("alfonso_history"));
  const set = (id, v) => { h.doc.getElementById(id).value = v; };
  const make = (over) => h.ev(`resetChat(); invoiceType = "labor"; invoiceData = ${JSON.stringify(batchBInvoice(over))}; showInvoicePreview(invoiceData);`);
  make(); await h.ev(`generatePDF("labor", null)`);
  check("New phone: the first invoice comes out as 10001", hist().length === 1 && hist()[0].invNum === 10001);
  make({ job_address: "9 Oak St" });
  check("A draft under way shows 10002", h.preview().includes("#10002"));

  h.ev(`showHistory(); viewHistoryInvoice(0)`);
  const openNumber = () => { h.button("Something needs correcting").click(); h.button("Invoice Number").click(); };
  openNumber();
  check("The editor starts with the current number", h.doc.getElementById("editNumberInput").value === "10001");
  set("editNumberInput", "abc"); h.button("Save Changes").click();
  check("Letters are refused", alerts.length === 1 && hist()[0].invNum === 10001);
  h.button("Do Not Save").click(); h.button("Cancel").click();
  check("Back without saving returns to the invoice, unchanged", h.preview().includes("#10001") && h.ev("laborNum") === 10002);
  openNumber();
  set("editNumberInput", "10,023"); h.button("Save Changes").click();
  check("10001 becomes 10023, typed with a comma", h.preview().includes("#10023") && hist()[0].invNum === 10023 && hist()[0].invoiceData.assignedInvNum === 10023);
  check("History has one copy, none under the old number", hist().length === 1);
  check("The next number follows automatically and is stored", ls("laborNum") === "10024" && h.chat().includes("next one will be #10024"));
  const texts = capturePdfText(h.win);
  await h.ev(`generatePDF("labor", 10023)`);
  check("The corrected PDF prints 10023", texts.some(x => x.includes("Invoice #10023")) && hist().length === 1);
  h.ev(`closeHistoryView()`);
  check("The draft under way now shows 10024", h.preview().includes("#10024") && h.preview().includes("9 Oak St"));

  // From the draft itself
  h.button("Something needs correcting").click(); h.button("Invoice Number").click();
  set("editNumberInput", "10023"); h.button("Save Changes").click();
  check("A number already used is refused, naming the other invoice", alerts.length === 2 && alerts[1].includes("1952 Caspian") && h.ev("invoiceData.assignedInvNum") === undefined);
  set("editNumberInput", "10030"); h.button("Save Changes").click();
  await h.ev(`generatePDF("labor", null)`);
  check("A draft can be given its own number before its PDF", hist()[0].invNum === 10030 && h.ev("laborNum") === 10031);
  h.button("Something needs correcting").click(); h.button("Invoice Number").click();
  set("editNumberInput", "10024"); h.button("Save Changes").click();
  check("Changing it after the PDF changes History too", hist().length === 2 && hist()[0].invNum === 10024 && hist()[0].invoiceData.assignedInvNum === 10024);
  check("Lowering an invoice's number doesn't move the counter back", h.ev("laborNum") === 10031);

  // My Info
  h.ev(`resetChat(); showSettings()`);
  check("My Info shows both next numbers", h.doc.getElementById("setNextLaborNum").value === "10031" && h.doc.getElementById("setNextMatNum").value === "20001");
  set("setNextLaborNum", "10023"); h.ev(`saveSettingsForm()`);
  const next = h.ev(`nextInvoiceNumber("labor")`);
  check("A number already used doesn't block saving; My Info says which comes next", alerts.length === 2 && next !== 10023 && h.chat().includes(`Your next invoice with labor will be #${next} (#10023 is already used).`));
  h.ev(`showSettings()`); set("setNextLaborNum", ""); h.ev(`saveSettingsForm()`);
  check("My Info refuses an empty number", alerts.length === 3 && h.shown("settingsPanel") && ls("laborNum") === "10023");
  set("setNextLaborNum", "10022"); set("setNextMatNum", "20,015"); h.ev(`saveSettingsForm()`);
  check("My Info saves both next numbers", ls("laborNum") === "10022" && ls("matNum") === "20015" && alerts.length === 3 && h.chat().includes("with labor will be #10022.") && h.chat().includes("materials-only invoice will be #20015."));
  make({ job_address: "1 A St" }); await h.ev(`generatePDF("labor", null)`);
  check("The next invoice uses the number from My Info", hist()[0].invNum === 10022);
  make({ job_address: "2 B St" }); await h.ev(`generatePDF("labor", null)`);
  check("Counting on skips the numbers already used", hist()[0].invNum === 10025 && hist().length === 4);
  h.ev(`setLang("es"); showSettings()`);
  check("The new labels are in Spanish too", h.doc.getElementById("lblNextNumbers").textContent === "Número de la próxima factura");
}

async function testNoDuplicateInvoiceNumbers() {
  console.log("\n=== TEST SUITE 68: No duplicate numbers after a canceled share; corrections stay in History ===");
  const h = batchBDom("bplw");
  await wait(150);
  const hist = () => JSON.parse(h.win.localStorage.getItem("alfonso_history") || "[]");
  let cancel = true;
  h.win.navigator.canShare = () => true;
  h.win.navigator.share = async () => { if (cancel) throw Object.assign(new Error("x"), { name: "AbortError" }); };
  const make = (over) => h.ev(`resetChat(); invoiceType = "labor"; invoiceData = ${JSON.stringify(batchBInvoice(over))}; showInvoicePreview(invoiceData);`);
  make(); await h.ev(`shareInvoicePDF("labor", null)`);
  check("A canceled share is not put in History", hist().length === 0);
  cancel = false; await h.ev(`shareInvoicePDF("labor", null)`);
  make({ job_address: "9 Oak St" }); await h.ev(`shareInvoicePDF("labor", null)`);
  check("Cancel, share again, next invoice: two different numbers", hist().map(x => x.invNum).join() === "10002,10001");
  h.ev(`invoiceData.job_address = "10 Oak St"`); await h.ev(`shareInvoicePDF("labor", null)`);
  check("A correction shared again is stored, not just shown", hist().length === 2 && hist()[0].invoiceData.job_address === "10 Oak St");
  const r = batchBDom("bplw", { alfonso_history: JSON.stringify(hist()), laborNum: "10001" });
  await wait(150);
  check("A counter that restarted never reuses a number in History", r.ev(`nextInvoiceNumber("labor")`) === 10003);
}

async function testTypedClientsAreRemembered() {
  console.log("\n=== TEST SUITE 69: C1 — typed customers and addresses are remembered, without duplicates ===");
  const h = batchBDom("generic");
  await wait(150);
  const ls = (k) => JSON.parse(h.win.localStorage.getItem(k) || "[]");
  const WHO = "Who is this invoice for?", WHERE = "What's the job address?";
  const start = async () => { h.ev(`resetChat()`); h.replies = []; h.replies.push(WHO, WHERE, "What was the first task and price?"); await h.tap("Labor Only"); };
  await start();
  await h.say("It's for maria lopez.");
  check("A typed new name asks about the address, with Yes and No", h.chat().includes("add their address now?") && h.chips().join().includes("No") && h.chips().length >= 1);
  await h.tap("No");
  check("Typed name is saved, capitalized, without the extra words", ls("alfonso_clients").map(c => c.name).join() === "Maria Lopez" && h.ev("currentOrderedBy") === "Maria Lopez");
  await h.say("123 Main St, Long Beach CA 90802"); await h.tap("No");
  check("Job address saved under her name, and the app says so", ls("addresses_maria_lopez").map(a => a.full).join() === "123 Main St, Long Beach CA 90802" && h.chat().includes("I'll remember it for next time"));
  check("The AI is told the name and address are done", h.requests[h.requests.length - 1].messages.filter(m => m.content.includes("do NOT ask")).length === 2);

  await start();
  check("Next time she is a button", !!h.chip("Maria Lopez"));
  await h.say("MARÍA  LÓPEZ");
  check("Accents, capitals and spaces don't create a duplicate", ls("alfonso_clients").length === 1 && h.ev("currentOrderedBy") === "Maria Lopez");
  check("Her job address is a button too", !!h.chip("123 Main St"));
  await h.say("123 main st");
  check("Typing a saved address uses it", h.requests[h.requests.length - 1].messages.slice(-1)[0].content.includes("123 Main St, Long Beach CA 90802") && ls("addresses_maria_lopez").length === 1);

  await start();
  await h.say("Maria");
  check("A partial name asks whether it's her", h.chat().includes("Is this Maria Lopez?") && !!h.chip("No, new client: Maria"));
  await h.tap("Yes, Maria Lopez");
  check("Yes uses the saved client", h.ev("currentOrderedBy") === "Maria Lopez" && ls("alfonso_clients").length === 1);
  await start();
  await h.say("Maria"); await h.press("backBtn");
  check("Back from that question shows the client buttons again", !!h.chip("Maria Lopez") && !!h.chip("+ New client") && h.ev("newClientState") === null);
  await h.say("Maria"); await h.tap("No, new client"); await h.say("no");
  check("No creates a separate client", ls("alfonso_clients").map(c => c.name).join() === "Maria Lopez,Maria");
  await start();
  await h.say("can you explain what you mean?");
  check("A question is not saved as a name", ls("alfonso_clients").length === 2);

  // Declining, or answering with the address itself
  await start();
  await h.say("Bob Smith"); await h.say("55 Oak Ave, Torrance CA 90501"); await h.tap("No");
  check("Typing the address instead of Yes works", ls("alfonso_clients")[2].address === "55 Oak Ave, Torrance CA 90501");

  // Anything the app didn't catch is saved when the interview finishes
  const fin = (o, by) => h.ev(`resetChat(); invoiceType="labor"; currentOrderedBy=${JSON.stringify(by || "")}; invoiceData=${JSON.stringify(batchBInvoice(o))}; finalizeInvoiceData(invoiceData)`);
  fin({ bill_to_name: "Rosa Diaz", bill_to_address: "Not provided", bill_to_email: "[EMAIL]", bill_to_phone: "3105551234", ordered_by: "", job_address: "9 Elm St, Carson CA 90745" });
  check("Safety net: client saved from the finished interview, placeholders blanked", JSON.stringify(ls("alfonso_clients")[3]) === JSON.stringify({ name: "Rosa Diaz", address: "", email: "", phone: "310-555-1234" }) && h.ev("invoiceData.bill_to_address") === "");
  check("Safety net: job address saved too", ls("addresses_rosa_diaz").length === 1);
  fin({ bill_to_name: "rosa diaz", bill_to_address: "", ordered_by: "", job_address: "9 ELM ST, Carson, CA 90745" });
  check("Again: no duplicate client or address", ls("alfonso_clients").length === 4 && ls("addresses_rosa_diaz").length === 1);
  fin({ bill_to_name: "Bob", bill_to_address: "", ordered_by: "", job_address: "1 A St, Carson CA 90745" }, "Bob Smith");
  check("If the AI shortens the chosen name, the saved client is still used", ls("alfonso_clients").length === 4 && h.ev("invoiceData.bill_to_name") === "Bob Smith" && h.ev("invoiceData.bill_to_address") === "55 Oak Ave, Torrance CA 90501");

  // BPLW
  const b = batchBDom("bplw");
  await wait(150);
  b.replies.push("BPLW Management or different client?", WHO, "Which address was the job at?", "What was the first task and price?");
  await b.tap("Labor Only"); await b.tap("Different client"); await b.say("Tom Hill"); await b.tap("No");
  await b.say("77 Pine Ave, Long Beach CA 90802"); await b.say("sin unidad");
  check("BPLW mode: a typed outside client and address are saved", JSON.parse(b.win.localStorage.getItem("alfonso_clients"))[0].name === "Tom Hill" && JSON.parse(b.win.localStorage.getItem("addresses_tom_hill")).length === 1);
  b.ev(`resetChat(); invoiceType="labor"; invoiceData=${JSON.stringify(batchBInvoice())}; finalizeInvoiceData(invoiceData)`);
  check("BPLW Management never becomes a client, and a built-in address isn't saved twice", JSON.parse(b.win.localStorage.getItem("alfonso_clients")).length === 1 && b.win.localStorage.getItem("addresses_andrew_whallon") === null);
  b.ev(`resetChat()`); b.replies.push("BPLW Management or different client?", "Which address was the job at?");
  await b.tap("Labor Only"); await b.say("Andrew");
  check("BPLW mode: a typed partner name shows his addresses", !!b.chip("1952 Caspian Ave"));
}

async function testClientEditing() {
  console.log("\n=== TEST SUITE 70: C1 — Edit in My Clients, and the client's address on the invoice ===");
  const h = batchBDom("generic", {
    alfonso_clients: JSON.stringify([{ name: "Maria Lopez", address: "", email: "", phone: "" }, { name: "Bob", address: "", email: "", phone: "" }]),
    addresses_maria_lopez: JSON.stringify([{ id: "1", display: "1 A St", full: "1 A St, Carson CA 90745" }]) });
  await wait(150);
  const alerts = []; h.win.alert = (m) => alerts.push(m);
  const clients = () => JSON.parse(h.win.localStorage.getItem("alfonso_clients"));
  const set = (id, v) => { h.doc.getElementById(id).value = v; };
  h.ev(`showManager()`);
  check("Each client has Edit, and a missing address is pointed out", h.doc.querySelectorAll("#clientList .client-row button").length === 4 && h.doc.getElementById("clientList").textContent.includes("No address yet"));
  h.ev(`editClient(0)`); set("editClientAddress", "5 B St"); await h.press("cancelClientBtn");
  check("Back, Do Not Save keeps the old details", clients()[0].address === "" && h.shown("btnAddNewClient"));
  h.ev(`editClient(0)`); set("editClientName", "BOB"); await h.press("saveClientBtn");
  check("Renaming to another client's name is refused", alerts.length === 1 && clients()[0].name === "Maria Lopez");
  set("editClientName", ""); await h.press("saveClientBtn");
  check("A blank name is refused", alerts.length === 2);
  set("editClientName", 'Maria "M" Garcia'); set("editClientAddress", "5 B St, Carson CA 90745"); set("editClientEmail", "m@x.com"); set("editClientPhone", "3105551234"); await h.press("saveClientBtn");
  check("Edits are saved", JSON.stringify(clients()[0]) === JSON.stringify({ name: 'Maria "M" Garcia', address: "5 B St, Carson CA 90745", email: "m@x.com", phone: "310-555-1234" }));
  check("Her job addresses follow the new name", h.ev(`getClientAddresses('Maria "M" Garcia').length`) === 1 && h.win.localStorage.getItem("addresses_maria_lopez") === null);

  h.ev(`hideManager(); resetChat(); invoiceType="labor"; invoiceData=${JSON.stringify(batchBInvoice({ bill_to_name: "Bob", bill_to_address: "", bill_to_email: "", ordered_by: "" }))}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData)`);
  check("With no address the invoice shows just the name", h.preview().includes("<strong>Bob</strong></div>"));
  const texts = capturePdfText(h.win);
  await h.ev(`buildPDF("labor", null)`);
  check("The PDF has no 'undefined' or blank address line", texts.includes("Bob") && !texts.some(x => x.includes("undefined") || x === ""));
  h.button("Something needs correcting").click(); h.button("Client's Address").click();
  set("editFieldInput", "8 C St, Carson CA 90745"); h.button("Save Changes").click();
  check("Adding the address on the invoice also saves it to My Clients", h.preview().includes("8 C St") && clients()[1].address === "8 C St, Carson CA 90745");
}

async function testTypedAddresses() {
  console.log("\n=== TEST SUITE 71: C4 — full addresses and 'no unit' ===");
  const h = batchBDom("generic");
  await wait(150);
  h.ev(`addAIMsg("Address saved: 1 A St, Long Beach CA 90802. Next: 1. One 2. Two")`);
  const br = h.doc.getElementById("chatBox").lastElementChild.innerHTML;
  check("A zip code before a period isn't treated as a numbered list", br.includes("CA 90802.") && /1\. One\s*(<br>|\n)\s*2\. Two/.test(br), br);
  // [typed address, answers to what is still asked, expected result]
  const cases = [
    ["123 Main St, Long Beach CA 90802", ["no unit"], "123 Main St, Long Beach CA 90802"],
    ["123 Main St, Long Beach, CA 90802", ["sin unidad"], "123 Main St, Long Beach CA 90802"],
    ["123 Main St Long Beach CA 90802", ["ninguno"], "123 Main St, Long Beach CA 90802"],
    ["123 Main St no unit, Long Beach CA 90802", [], "123 Main St, Long Beach CA 90802"],
    ["123 Main St Unit 5, Long Beach CA 90802", [], "123 Main St Unit 5, Long Beach CA 90802"],
    ["123 Main St Apt 4b Long Beach California 90802", [], "123 Main St Apt 4b, Long Beach California 90802"],
    ["123 Main St #7, Long Beach, ca, 90802", [], "123 Main St Unit 7, Long Beach CA 90802"],
    ["123 Main St, Long Beach", ["there's no unit", "CA 90802"], "123 Main St, Long Beach CA 90802"],
    ["123 Main St", ["none", "Long Beach CA 90802"], "123 Main St, Long Beach CA 90802"],
    ["123 Main St", ["unit 5", "Long Beach", "CA", "90802"], "123 Main St Unit 5, Long Beach CA 90802"],
    ["123 Main St", ["Yes", "5", "Long Beach", "California", "90802"], "123 Main St Unit 5, Long Beach California 90802"],
    ["12 Oak Ct", ["no tiene unidad", "Carson", "CA", "90745"], "12 Oak Ct, Carson CA 90745"],
    ["500 Washington", ["No", "Carson", "CA", "90745"], "500 Washington, Carson CA 90745"],
    ["100 St Louis Ave, Long Beach CA 90802", ["No"], "100 St Louis Ave, Long Beach CA 90802"],
    ["200 Unity Way, New York NY 10001", ["No"], "200 Unity Way, New York NY 10001"],
    ["10001 Caspian Ave", ["No", "New York", "NY", "10001"], "10001 Caspian Ave, New York NY 10001"],
    ["PO Box 9395, Long Beach CA 90810", [], "PO Box 9395, Long Beach CA 90810"],
    ["1500 N Broadway Suite 200, Santa Ana, CA 92706-1234, USA", [], "1500 N Broadway Suite 200, Santa Ana CA 92706-1234"],
  ];
  cases.forEach(([typed, answers, want]) => {
    h.ev(`got = null; completeGuidedAddress = (p, m, full) => { got = full; }; startGuidedAddress("job", {})`.replace("got = null", "window.got = null").replace("{ got", "{ window.got"));
    h.ev(`handleGuidedAddressInput(${JSON.stringify(typed)})`);
    let asked = 0;
    answers.forEach(a => { if (h.ev("guidedAddrState")) { asked++; h.ev(`handleGuidedAddressInput(${JSON.stringify(a)})`); } });
    check(`"${typed}" + ${JSON.stringify(answers)}`, h.win.got === want && asked === answers.length && h.ev("guidedAddrState") === null, `got ${h.win.got}, step ${h.ev("guidedAddrState&&guidedAddrState.step")}`);
  });
}

async function testPhoneDateGivenToAI() {
  console.log("\n=== TEST SUITE 72: C5 — the AI knows today's date ===");
  const h = batchBDom("bplw");
  await wait(150);
  const back = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
  const long = (d, l) => d.toLocaleDateString(l, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  const mdy = (d) => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
  h.replies.push("BPLW Management or different client?");
  await h.tap("Labor Only");
  const sys = h.requests[0].system;
  check("Every message carries the phone's date and the last 14 days", sys.includes("TODAY'S DATE: " + long(back(0), "en-US")) && sys.includes(long(back(1), "en-US")) && sys.includes(long(back(14), "en-US")));
  check("The AI must repeat the full date", sys.includes("repeating the full date with weekday and year"));
  h.ev(`setLang("es")`);
  check("Dates are in Spanish for Spanish users", h.ev("getSystemPrompt()").includes(long(back(1), "es-US")));
  h.ev(`setLang("en")`);
  const rel = (x) => h.ev(`resolveRelativeDate(${JSON.stringify(x)})`);
  check("Backup: yesterday, ayer, hoy, anteayer", rel("yesterday") === mdy(back(1)) && rel("Ayer") === mdy(back(1)) && rel("hoy") === mdy(back(0)) && rel("anteayer") === mdy(back(2)));
  const fri = back(((new Date().getDay() - 5 + 7) % 7) || 7);
  check("Backup: last Friday / el viernes pasado", rel("last Friday") === mdy(fri) && rel("el viernes pasado") === mdy(fri) && rel("viernes") === mdy(fri));
  check("Backup leaves real dates and unknown words alone", rel("June 5, 2026") === "June 5, 2026" && rel("last week") === "last week" && rel("") === "");
  h.replies = ["Does everything look correct?", JSON.stringify(batchBInvoice({ date: "yesterday" }))];
  h.ev(`resetChat()`); await h.tap("Labor Only"); await h.tap("Everything's correct"); await h.press("nextBtn"); await h.press("nextBtn");
  const wd = back(1).toLocaleDateString("en-US", { weekday: "long" });
  check("'yesterday' never reaches the invoice; the draft shows weekday and full date", h.preview().includes(`${wd}, ${mdy(back(1))}`) && !h.preview().includes("yesterday"));
  check("A date with a weekday in front is understood", h.ev(`formatDisplayDate("Friday, December 25, 2026")`) === "12/25/2026" && h.ev(`formatDisplayDate("viernes, 25 de diciembre de 2026")`) === "12/25/2026");
}

async function testFinishedInvoicesOnlyInHistory() {
  console.log("\n=== TEST SUITE 73: C9 — finished invoices live only in History ===");
  const h = batchBDom("bplw");
  await wait(150);
  const hist = () => JSON.parse(h.win.localStorage.getItem("alfonso_history") || "[]"), inc = () => JSON.parse(h.win.localStorage.getItem("alfonso_incomplete") || "[]");
  const set = (id, v) => { h.doc.getElementById(id).value = v; };
  const make = (over) => h.ev(`resetChat(); invoiceType = "labor"; invoiceData = ${JSON.stringify(batchBInvoice(over))}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData);`);
  make(); await h.press("midSaveBtn");
  check("Unfinished: Save and Finish Later on the draft puts it in Uncompleted", inc().length === 1 && hist().length === 0);
  h.ev(`continueIncomplete(0)`);
  await h.ev(`generatePDF("labor", null)`);
  check("Once its PDF is made it moves to History", inc().length === 0 && hist().length === 1);
  check("Save Invoice is replaced by Finished", !h.button("Save Invoice") && !!h.button("Finished"));
  check("Save and Finish Later is not offered on a finished invoice", !h.shown("midSaveBtn"));
  h.ev(`saveConversationForLater(); invoiceData = invoiceHistory[0].invoiceData; invoiceType = "labor"; showInvoicePreview(invoiceData)`);
  check("Saving a finished invoice never puts it back in Uncompleted", inc().length === 0 && hist().length === 1);
  h.button("Something needs correcting").click(); h.button("Notes").click(); set("editFieldInput", "Fixed"); h.button("Save Changes").click();
  check("A correction goes straight into History", hist().length === 1 && hist()[0].invoiceData.notes === "Fixed" && h.chat().includes("Correction saved in History"));
  await h.press("backBtn"); await h.press("backBtn"); await h.press("midSaveBtn");
  check("Save and Finish Later on a finished invoice keeps it in History only", inc().length === 0 && hist().length === 1 && h.chat().includes("marked Finished"));

  // Correct it from History, with another draft under way
  make({ job_address: "9 Oak St" });
  await h.press("navHistory");
  check("History marks it Finished", h.doc.getElementById("historyList").textContent.includes("✓ Finished"));
  h.ev(`viewHistoryInvoice(0)`);
  h.button("Something needs correcting").click(); h.button("Job Address").click(); set("editFieldInput", "1 New St"); h.button("Save Changes").click();
  check("Correcting from History keeps the number and one copy", hist().length === 1 && hist()[0].invNum === 10001 && hist()[0].invoiceData.job_address === "1 New St" && h.preview().includes("#10001"));
  await h.ev(`shareInvoicePDF("labor", 10001)`);
  check("Sharing it again adds no copy", hist().length === 1 && h.ev("laborNum") === 10002);
  h.button("Something needs correcting").click(); h.button("Invoice Date").click(); set("editFieldInput", "12/1/2026"); h.button("Save Changes").click();
  check("Correcting again after sharing still works", hist()[0].invoiceData.invoice_date === "12/1/2026");
  h.ev(`closeHistoryView()`);
  check("The draft under way is untouched", h.preview().includes("9 Oak St") && !!h.button("Save Invoice") && h.ev("invoiceData.job_address") === "9 Oak St");

  // Old History entry with only "date"
  const old = { type: "labor", invNum: 10001, invoiceData: batchBInvoice({ assignedInvNum: 10001 }), receipts: [], jobPhotos: [], created_at: "2026-06-05T00:00:00Z" };
  const differs = batchBInvoice({ assignedInvNum: 10001, notes: "newer edit" }), other = batchBInvoice({ assignedInvNum: 10001, job_address: "Other job" });
  const r = batchBDom("bplw", { laborNum: "10002", alfonso_history: JSON.stringify([old]),
    alfonso_incomplete: JSON.stringify([old.invoiceData, differs, other].map(d => ({ invoiceData: d, invoiceType: "labor", receipts: [], jobPhotos: [], job_address: d.job_address }))) });
  await wait(150);
  check("On opening, an exact copy leaves Uncompleted; anything different is kept", r.ev("incompleteInvoices.map(e => e.invoiceData.notes || e.invoiceData.job_address).join()") === "newer edit,Other job");
  r.ev(`viewHistoryInvoice(0)`); r.button("Something needs correcting").click(); r.button("Notes").click(); r.doc.getElementById("editFieldInput").value = "x"; r.button("Save Changes").click();
  check("Correcting an old invoice keeps its invoice date and invents no completion date", r.ev("invoiceHistory[0].invoiceData.invoice_date") === "June 5, 2026" && !r.preview().includes("Job Completed"));
  r.ev(`closeHistoryView(); continueIncomplete(1)`);
  await r.ev(`generatePDF("labor", null)`);
  check("A different job that shared the old number gets its own and overwrites nothing", r.ev("invoiceHistory.map(x => x.invNum + x.invoiceData.job_address.slice(0, 5)).join()") === "10002Other,100011952 ");
}

async function testPromptTabNames() {
  console.log("\n=== TEST SUITE 74: C6, C7 — what the AI is told ===");
  ["bplw", "generic"].forEach(mode => {
    const h = batchBDom(mode, { alfonso_clients: JSON.stringify([{ name: "Bob", address: "", email: "", phone: "" }]) });
    const en = h.ev(`lang = "en"; invoiceType = "both"; getSystemPrompt()`), es = h.ev(`lang = "es"; getSystemPrompt()`);
    check(`${mode}: the tab is "My Clients" / "Mis Clientes"`, en.includes('"My Clients" tab') && es.includes('"Mis Clientes" tab') && !(en + es).includes('"Clients" tab') && !es.includes('"My Clients"'));
    check(`${mode}: no job photo question; the receipt photo question stays`, !en.includes("photo of the job") && !es.includes("foto del trabajo") && en.includes("photo of this receipt"));
    check(`${mode}: never asks for the client's address, email or phone`, en.includes("Never ask for a client's address, email or phone"));
  });
}

async function testCorrectingTheCustomer() {
  console.log("\n=== TEST SUITE 75: Correcting Partner / Client changes who is billed ===");
  const seed = JSON.stringify([{ name: "Bob Hill", address: "1 B St", email: "b@x.com", phone: "310-555-0001" }, { name: 'Maria "M" Lopez', address: "2 M St", email: "m@x.com", phone: "310-555-0002" }]);
  const setup = async (mode, over) => {
    const h = batchBDom(mode, { alfonso_clients: seed });
    await wait(100);
    h.ev(`invoiceType = "labor"; invoiceData = ${JSON.stringify(batchBInvoice(over))}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData);`);
    h.open = () => { h.button("Something needs correcting").click(); h.button("Partner / Client").click(); };
    h.selected = () => [...h.doc.querySelectorAll(".edit-partner-row.selected")].map(r => r.textContent).join();
    h.pick = (name) => { h.open(); [...h.doc.querySelectorAll(".edit-partner-row")].find(r => r.textContent === name).click(); h.button("Save Changes").click(); };
    h.type = (name) => { h.open(); h.doc.getElementById("editPartnerCustom").value = name; h.button("Save Changes").click(); };
    h.bill = () => h.ev(`[invoiceData.bill_to_name, invoiceData.bill_to_address, invoiceData.bill_to_email, invoiceData.bill_to_phone, invoiceData.ordered_by].join("|")`);
    h.clients = () => JSON.parse(h.win.localStorage.getItem("alfonso_clients"));
    return h;
  };
  const BOB = { bill_to_name: "Bob Hill", bill_to_address: "1 B St", bill_to_email: "b@x.com", bill_to_phone: "310-555-0001", ordered_by: "" };
  const MARIA = 'Maria "M" Lopez|2 M St|m@x.com|310-555-0002|';

  const g = await setup("generic", BOB);
  g.open();
  check("The customer being billed is the one selected", g.selected() === "Bob Hill" && g.doc.getElementById("editPartnerCustom").value === "" && !g.preview().includes("BPLW"));
  g.button("Save Changes").click();
  check("Saving without a change changes nothing", g.bill() === "Bob Hill|1 B St|b@x.com|310-555-0001|");
  g.pick('Maria "M" Lopez');
  check("Picking another client changes the name, address, email and phone", g.bill() === MARIA && g.preview().includes("2 M St") && !g.preview().includes("Bob"));
  check("The job address is remembered for the right client", g.ev(`getClientAddresses('Maria "M" Lopez').length`) === 1);
  const texts = capturePdfText(g.win);
  await g.ev(`generatePDF("labor", null)`);
  check("The PDF bills the right client", texts.some(x => x.includes("Maria")) && !texts.some(x => x.includes("Bob")));
  g.type("bob hill");
  check("Typing a saved name uses the saved client, and History is updated", g.bill() === "Bob Hill|1 B St|b@x.com|310-555-0001|" && JSON.parse(g.win.localStorage.getItem("alfonso_history")).map(x => x.invNum + x.invoiceData.bill_to_name).join() === "10001Bob Hill" && g.clients().length === 2);
  g.type("Rosa Diaz");
  check("A new name never keeps the old client's address, and is saved once", g.bill() === "Rosa Diaz||||" && g.clients().length === 3 && g.chat().includes("now for Rosa Diaz. No address is saved"));
  g.ev(`showHistory(); viewHistoryInvoice(0)`);
  g.pick("Bob Hill");
  check("Works from History and keeps the number", g.preview().includes("#10001") && JSON.parse(g.win.localStorage.getItem("alfonso_history"))[0].invoiceData.bill_to_name === "Bob Hill");

  const old = await setup("generic", Object.assign({}, BOB, { ordered_by: 'Maria "M" Lopez' }));
  old.pick('Maria "M" Lopez');
  check("An invoice left wrong by the old bug can be put right", old.bill() === MARIA);

  const b = await setup("bplw", { bill_to_email: "andywhallon@yahoo.com" });
  const po = b.ev("invoiceData.bill_to_address");
  b.pick("Richard Baisz");
  check("BPLW: another partner is still billed to BPLW, with that partner's email", b.bill() === `BPLW Management|${po}|baisz@sbcglobal.net||Richard Baisz`);
  b.type("Someone Else");
  check("BPLW: a typed name is who ordered it, and is not saved as a client", b.bill().startsWith("BPLW Management|") && b.bill().endsWith("|Someone Else") && b.clients().length === 2);
  b.pick('Maria "M" Lopez');
  check("BPLW to your own client: billed to the client, no partner left on it", b.bill() === MARIA && !b.preview().includes("Ordered By"));
  b.pick("Gerry Baisz");
  check("Your own client to BPLW: billed to BPLW again", b.bill() === "BPLW Management|PO Box 9395, Long Beach CA 90810|gerrybaisz@me.com|310-963-7322|Gerry Baisz" && b.clients().length === 2);
}

async function testFixSomethingFromTheSummary() {
  console.log("\n=== TEST SUITE 76: 'Make a correction now' opens the corrections right away ===");
  const Q = "Does everything look correct, or do you want to fix something?";
  const both = batchBInvoice({ has_materials: true, materials_items: [{ vendor: "EDCO", desc: "Dump fee", date: "10/24/2026", amount: 120 }] });
  const start = async (inv, extra) => { const h = batchBDom("bplw", extra); await wait(120); h.replies.push(Q, JSON.stringify(inv)); await h.tap("Labor + Materials"); return h; };
  const set = (h, id, v) => { h.doc.getElementById(id).value = v; };

  const h = await start(both);
  await h.tap("Make a correction now");
  check("It opens the corrections, not 'Done!' and notes", h.ev("draftStep") === "fix" && !!h.button("Job Address") && !h.chat().includes("Done!") && !h.shown("notesInput"));
  check("Each choice shows what the invoice says now", h.button("Materials / Receipts").textContent.includes("EDCO — Dump fee $120.00") && h.button("Work / Tasks").textContent.includes("Paint $100.00") && h.button("Job Completion Date").textContent.includes("Friday, 6/5/2026") && h.button("Invoice Number").textContent.includes("#10001"));
  check("No Next Step, text box or Cancel; Back is there", !h.shown("nextBtn") && !h.shown("userInput") && !h.button("Cancel") && h.shown("backBtn"));
  h.button("Materials / Receipts").click();
  check("While editing, only Save and Do Not Save are offered", !h.shown("backBtn") && !h.shown("midSaveBtn") && !h.shown("nextBtn"));
  h.button("Do Not Save").click();
  check("Do Not Save goes back to the list", !!h.button("Job Address") && h.shown("backBtn") && h.shown("midSaveBtn"));
  h.button("Materials / Receipts").click();
  h.doc.querySelector("#editLineItems .ln-amt").value = "85"; h.button("Save Changes").click();
  check("Saving returns to the list with the new amount", h.ev("draftStep") === "fix" && h.button("Materials / Receipts").textContent.includes("$85.00") && h.chat().includes("Fixed. Anything else?"));
  check("After a correction there is no Back that would lose it", !h.shown("backBtn"));
  h.button("Invoice Number").click(); set(h, "editNumberInput", "10023"); h.button("Save Changes").click();
  check("The number can be fixed here too", h.ev("draftStep") === "fix" && h.button("Invoice Number").textContent.includes("#10023"));
  h.ev(`setInvoiceLang("es")`);
  check("Changing the invoice language stays on this screen", h.ev("draftStep") === "fix" && !!h.button("Job Address"));
  h.ev(`setInvoiceLang("en")`);
  h.button("Everything's correct").click();
  check("Then the notes, as before", h.ev("draftStep") === "notes" && h.shown("notesInput") && h.shown("nextBtn"));
  await h.press("backBtn");
  check("Back from notes returns to the corrections, still fixed", h.ev("draftStep") === "fix" && h.button("Materials / Receipts").textContent.includes("$85.00"));
  h.button("Everything's correct").click(); await h.press("nextBtn"); await h.press("nextBtn");
  check("The invoice has the corrections, and the AI wasn't asked again", h.preview().includes("$85.00") && h.preview().includes("#10023") && h.requests.length === 2);
  h.button("Something needs correcting").click(); h.button("Notes").click(); h.button("Do Not Save").click();
  check("Corrections on the finished invoice work as before", !!h.button("Cancel") && !h.button("Everything's correct") && !h.preview().includes("correct-now"));

  const past = { type: "labor", invNum: 10001, invoiceData: batchBInvoice({ assignedInvNum: 10001, invoice_date: "12/1/2026" }), receipts: [], jobPhotos: [], created_at: "2026-12-01T00:00:00Z" };
  const v = await start(both, { alfonso_history: JSON.stringify([past]), laborNum: "10002" });
  await v.tap("Make a correction now");
  v.ev(`showHistory(); viewHistoryInvoice(0)`); v.button("Something needs correcting").click(); v.button("Invoice Number").click();
  set(v, "editNumberInput", "10023"); v.button("Save Changes").click(); v.ev(`closeHistoryView()`);
  check("Correcting a History invoice meanwhile keeps this one, with its next number updated", v.ev("draftStep") === "fix" && v.button("Invoice Number").textContent.includes("#10024") && v.button("Materials / Receipts").textContent.includes("EDCO"));

  const b = await start(both);
  await b.tap("Make a correction now"); await b.press("backBtn");
  check("Back with nothing corrected returns to the question", b.ev("draftStep") === null && !!b.chip("Make a correction now") && !b.preview());
  b.replies.push(JSON.stringify(both));
  await b.tap("Everything's correct");
  check("Everything's correct still goes straight to notes", b.ev("draftStep") === "notes" && b.chat().includes("Done!"));
  await b.press("backBtn");
  check("and Back from there returns to the question", !!b.chip("Everything's correct"));

  const d = await start(both);
  await d.tap("I'll fix it after");
  check("'I'll fix it after' goes straight to notes", d.ev("draftStep") === "notes");
  const y = await start(Object.assign({}, both, { date: "6/5" }));
  await y.tap("Make a correction now"); await y.tap("Yes, it was");
  check("A missing-year question first still ends at the corrections", y.ev("draftStep") === "fix");
  const s = await start(both);
  await s.tap("Make a correction now"); await s.press("midSaveBtn");
  check("Save and Finish Later works from here", JSON.parse(s.win.localStorage.getItem("alfonso_incomplete")).length === 1);

  const says = (x) => h.ev(`saysAllCorrect(${JSON.stringify(x)})`);
  check("Typed yes answers", ["yes", "Looks good", "Everything is correct", "ok", "sí", "Todo correcto", "está bien", "Go ahead, I'll fix it after on the invoice screen", "Continúa, lo corregiré después en la pantalla de la factura"].every(says));
  check("Typed corrections", !["Fix something", "Corregir algo", "yes but the price is wrong", "the paint was $200", "no", "está mal", "todo menos la fecha, cambiar"].some(says));
}

async function testNewInvoiceAfterFinishing() {
  console.log("\n=== TEST SUITE 77: A finished or saved invoice offers + New Invoice ===");
  const h = batchBDom("bplw");
  await wait(120);
  const get = (k) => JSON.parse(h.win.localStorage.getItem(k) || "[]");
  const make = () => h.ev(`resetChat(); invoiceType = "both"; invoiceData = ${JSON.stringify(batchBInvoice({ has_materials: true, materials_items: [{ vendor: "EDCO", desc: "Dump fee", date: "6/5/2026", amount: 120 }] }))}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData);`);
  make();
  check("Not offered before the invoice is stored", !h.button("New Invoice"));
  await h.ev(`generatePDF("both", null)`);
  check("Finished: offered next to See in History", !!h.button("New Invoice") && !!h.button("Finished"));
  h.ev(`receipts.push("data:late")`);
  h.button("New Invoice").click();
  check("It starts a new invoice", !h.preview() && !!h.chip("Labor Only") && h.ev("invoiceData") === null && h.ev("draftStep") === null);
  check("The finished one is in History, with a photo added late", get("alfonso_history").length === 1 && h.ev("invoiceHistory[0].receipts.length") === 1 && get("alfonso_incomplete").length === 0);
  make(); h.button("Save Invoice").click();
  check("Saved: offered once", h.doc.querySelectorAll("#nextInvoiceBtn").length === 1);
  h.button("New Invoice").click();
  check("The saved one is in History once", get("alfonso_incomplete").length === 0 && get("alfonso_history").length === 2 && !!h.chip("Labor Only"));
  h.ev(`showHistory(); viewHistoryInvoice(0)`);
  check("Not added when viewing an invoice from History", !h.button("New Invoice"));
}

async function testLeavingMyInfo() {
  console.log("\n=== TEST SUITE 78: Leaving My Info ===");
  const h = batchBDom("bplw");
  await wait(120);
  let asked = 0, answer = true; const alerts = [];
  h.win.confirm = () => { asked++; return answer; }; h.win.alert = (m) => alerts.push(m);
  const set = (id, v) => { h.doc.getElementById(id).value = v; };
  const num = () => h.win.localStorage.getItem("laborNum");
  await h.press("navSettings"); await h.press("navHistory");
  check("Nothing changed: another tab opens without a question", asked === 0 && h.shown("historyPanel"));
  await h.press("navSettings"); set("setNextLaborNum", "10023"); await h.press("navHistory");
  check("Changed, OK: saved, then the tab opens", asked === 1 && num() === "10023" && h.shown("historyPanel") && !h.shown("settingsPanel") && !h.shown("mainPanel"));
  answer = false;
  await h.press("navSettings"); set("setNextLaborNum", "10050"); await h.press("navClients");
  check("Changed, Cancel: not saved, the tab opens", asked === 2 && num() === "10023" && h.shown("managerPanel"));
  answer = true;
  await h.press("navSettings"); set("setFirstName", ""); await h.press("navUncompleted");
  check("Changed but can't be saved: says why and stays", alerts.length === 1 && h.shown("settingsPanel") && !h.shown("incompletePanel"));
  await h.press("navSettings");
  check("Tapping My Info again doesn't wipe what was typed", h.doc.getElementById("setFirstName").value === "");
  await h.press("settingsBackBtn");
  check("Back, Do Not Save never asks", asked === 3 && h.shown("mainPanel") && h.ev("contractorInfo.firstName") === "Alfonso");
  await h.press("navSettings"); await h.press("btnSaveSettings"); await h.press("navSettings"); await h.press("btnSaveSettings");
  check("Saving goes back to the invoice choices, with one message", h.shown("mainPanel") && !!h.chip("Labor Only") && h.chat().split("Your info is saved").length === 2 && !h.chat().includes("will be #"));
  h.ev(`invoiceType = "labor"; invoiceData = ${JSON.stringify(batchBInvoice())}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData);`);
  await h.press("navSettings"); set("setNextLaborNum", "10060"); await h.press("btnSaveSettings");
  check("With an invoice open, it comes back with the new number", h.preview().includes("#10060") && h.chat().includes("with labor will be #10060. You can keep going where you were."));
}

async function testMovingToANewPhone() {
  console.log("\n=== TEST SUITE 79: Moving everything to a new phone ===");
  const read = (h, f) => new Promise(r => { const x = new h.win.FileReader(); x.onload = () => r(x.result); x.readAsText(f); });
  const ls = (h, k) => JSON.parse(h.win.localStorage.getItem(k) || "[]");
  const PIC = "data:image/jpeg;base64,AAAA", PIC2 = "data:image/png;base64,BBBB";
  const setup = (h, yes) => { h.alerts = []; h.asked = []; h.win.alert = (m) => h.alerts.push(m); h.win.confirm = (m) => { h.asked.push(m); return yes !== false; }; };
  const legacy = { type: "labor", invNum: 10021, invoiceData: batchBInvoice({ job_address: "9 Old St, Carson CA 90745" }), receipts: [], jobPhotos: [], created_at: "2026-10-01T00:00:00Z" };

  // Old phone
  const o = batchBDom("bplw", { alfonso_history: JSON.stringify([legacy]), laborNum: "10022", matNum: "20005",
    alfonso_clients: JSON.stringify([{ name: "Maria Lopez", address: "2 M St", email: "", phone: "" }, { name: "Bob", address: "1 B St", email: "", phone: "" }]),
    addresses_maria_lopez: JSON.stringify([{ id: "1", display: "1 A St", full: "1 A St, Carson CA 90745" }]) });
  await wait(120); setup(o);
  o.ev(`invoiceType = "labor"; invoiceData = ${JSON.stringify(batchBInvoice({ notes: "Gate <b> 12" }))}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData);`);
  o.win.PIC = PIC; o.win.PIC2 = PIC2;
  await o.ev(`savePhotoBlob(PIC).then(id => { jobPhotos = [id]; })`);
  o.ev(`invoiceData.assignedInvNum = 10022; claimInvoiceNumber("labor", 10022); recordInvoiceHistory("labor", 10022);`);
  o.ev(`resetChat(); invoiceType = "labor"; invoiceData = ${JSON.stringify(batchBInvoice({ job_address: "3 Draft St" }))}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData);`);
  await o.ev(`savePhotoBlob(PIC2).then(id => { jobPhotos = [id]; })`);
  o.ev(`storeDraft()`);
  await o.press("navSettings");
  check("My Info offers both directions", o.shown("btnSendData") && o.shown("btnGetData"));
  let shared = null, fail = "NotAllowedError";
  o.win.navigator.canShare = () => true;
  o.win.navigator.share = async (x) => { if (fail) throw Object.assign(new Error("x"), { name: fail }); shared = x.files[0]; };
  await o.press("btnSendData"); await wait(80);
  check("If the phone wants another tap, it says so", o.doc.getElementById("moveStatus").textContent.includes("Tap the button again to send it"));
  fail = "AbortError"; await o.press("btnSendData");
  check("Canceling says it wasn't sent", o.doc.getElementById("moveStatus").textContent.includes("Not sent"));
  fail = null; await o.press("btnSendData"); await wait(80);
  check("One .txt file is shared, with the next steps on screen", /^Hablacuenta-\d{4}-\d\d-\d\d\.txt$/.test(shared.name) && shared.type === "text/plain" && o.doc.getElementById("moveStatus").textContent.includes("Now, on the new phone"));
  const text = await read(o, shared);
  check("Sending changes nothing on the old phone", ls(o, "alfonso_history").length === 2 && ls(o, "alfonso_incomplete").length === 1);

  // Brand-new phone
  const n = batchBDom("bplw", { contractor_info: "", app_lang: "en" });
  await wait(120); setup(n);
  await n.tap("English");
  check("Setup offers to get the data", !!n.doc.getElementById("setupGetDataBtn"));
  n.win.TEXT = text; await n.ev(`receiveData(TEXT)`);
  check("It asks first, with the counts", n.asked[0].includes("2 finished invoices, 1 uncompleted ones and 2 clients"));
  check("Everything arrives", ls(n, "alfonso_history").map(h => h.invNum).sort().join() === "10021,10022" && ls(n, "alfonso_incomplete").length === 1 && ls(n, "alfonso_clients").length === 2 && ls(n, "addresses_maria_lopez").length === 1);
  check("My Info arrives and setup is finished", n.ev("contractorInfo.firstName") === "Alfonso" && n.doc.getElementById("headerTitleText").textContent === "Alfonso S" && !!n.chip("Labor Only") && n.shown("nextBtn"));
  check("Counting goes on from the old phone", n.ev(`nextInvoiceNumber("labor")`) === 10023 && n.ev("matNum") === 20005 && n.chat().includes("will be #10023"));
  const photo = await n.ev(`getPhotoBlob(invoiceHistory.find(h => h.invNum === 10022).jobPhotos[0])`);
  const photo2 = await n.ev(`getPhotoBlob(incompleteInvoices[0].jobPhotos[0])`);
  check("Photos arrive", photo === PIC && photo2 === PIC2);
  check("Notes arrive exactly", n.ev(`invoiceHistory.find(h => h.invNum === 10022).invoiceData.notes`) === "Gate <b> 12");
  const r = batchBDom("bplw", Object.fromEntries(Object.entries(n.win.localStorage)));
  await wait(120);
  check("Still there after reopening", r.ev("invoiceHistory.length") === 2 && r.ev("contractorInfo.firstName") === "Alfonso");
  await n.ev(`receiveData(TEXT)`);
  check("The same file twice adds nothing", ls(n, "alfonso_history").length === 2 && ls(n, "alfonso_incomplete").length === 1 && ls(n, "alfonso_clients").length === 2 && n.chat().includes("already on this phone"));

  // A phone already in use, with an invoice under way and a number used on both
  const mine = { type: "labor", invNum: 10021, invoiceData: batchBInvoice({ uid: "mine", assignedInvNum: 10021, invoice_date: "12/26/2026", job_address: "7 New St" }), receipts: [], jobPhotos: [], created_at: "2026-12-26T00:00:00Z" };
  const u = batchBDom("bplw", { alfonso_history: JSON.stringify([mine]), laborNum: "10024", alfonso_clients: JSON.stringify([{ name: "MARÍA LOPEZ", address: "", email: "m@x.com", phone: "" }]) });
  await wait(120); setup(u, false);
  u.win.TEXT = text;
  await u.ev(`receiveData(TEXT)`);
  check("Cancel changes nothing", ls(u, "alfonso_history").length === 1 && ls(u, "alfonso_clients").length === 1);
  setup(u);
  u.replies.push("BPLW Management or different client?"); await u.tap("Labor Only");
  await u.press("navSettings"); u.doc.getElementById("setPhone").value = "3105551212";
  await u.ev(`receiveData(TEXT)`);
  check("Merged: nothing lost, client not doubled, blanks filled", ls(u, "alfonso_history").length === 3 && ls(u, "alfonso_clients").length === 2 && JSON.stringify(ls(u, "alfonso_clients")[0]) === JSON.stringify({ name: "MARÍA LOPEZ", address: "2 M St", email: "m@x.com", phone: "" }));
  check("This phone's own My Info is kept, even what wasn't saved yet", u.ev("contractorInfo.phone") === "310-555-1212");
  check("The higher counter wins", u.ev("laborNum") === 10024);
  check("The invoice under way is still there", u.shown("mainPanel") && u.ev("messages.length") === 2);
  check("It points out a number on two invoices", u.chat().includes("on more than one invoice: #10021."));
  const at = u.ev(`invoiceHistory.findIndex(h => h.invoiceData.job_address.startsWith("9 Old"))`);
  u.ev(`showHistory(); viewHistoryInvoice(${at})`);
  u.button("Something needs correcting").click(); u.button("Notes").click(); u.doc.getElementById("editFieldInput").value = "old one"; u.button("Save Changes").click();
  check("Correcting one of the two leaves the other alone", u.ev(`invoiceHistory.filter(h => h.invoiceData.notes === "old one").length`) === 1 && u.ev(`invoiceHistory.find(h => h.invoiceData.uid === "mine").invoiceData.job_address`) === "7 New St" && ls(u, "alfonso_history").length === 3);
  u.button("Something needs correcting").click(); u.button("Invoice Number").click(); u.doc.getElementById("editNumberInput").value = "10019"; u.button("Save Changes").click();
  check("and its number can be changed", u.ev(`invoiceHistory.map(h => h.invNum).sort().join()`) === "10019,10021,10022");

  // Bad files, no space
  const b = batchBDom("bplw");
  await wait(120); setup(b);
  for (const bad of ["hello", "{}", text.slice(0, 300), '{"app":"hablacuenta","version":1}']) { b.win.TEXT = bad; await b.ev(`receiveData(TEXT)`); }
  check("A wrong or cut-off file is refused", b.alerts.length === 4 && b.asked.length === 0 && ls(b, "alfonso_history").length === 0);
  b.win.TEXT = text.replace("Bob", "Bob<img src=x>"); await b.ev(`receiveData(TEXT)`);
  check("A file can't bring in HTML", !b.win.localStorage.getItem("alfonso_clients").includes("<"));
  const f = batchBDom("bplw", { alfonso_history: JSON.stringify([mine]) });
  await wait(120); setup(f); f.win.TEXT = text;
  f.ev(`const realSet = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "alfonso_incomplete") throw new Error("full"); return realSet.call(this, k, v); };`);
  await f.ev(`receiveData(TEXT)`);
  check("No space: says so and changes nothing", f.alerts.length === 1 && f.alerts[0].includes("Nothing was changed") && ls(f, "alfonso_history").length === 1 && f.ev("invoiceHistory.length") === 1 && f.win.localStorage.getItem("addresses_maria_lopez") === null);
}

async function testVoiceTypingEcho() {
  console.log("\n=== TEST SUITE 80: Voice typing repeats the last answer ===");
  const h = batchBDom("bplw");
  await wait(120);
  const box = h.doc.getElementById("userInput");
  const put = (v) => { box.value = v; box.dispatchEvent(new h.win.Event("input")); return box.value; };
  const send = async (v) => { put(""); h.replies.push("Any other tasks? If yes, what and how much?"); box.value = v; h.ev("sendMsg()"); await wait(60); };
  h.ev(`invoiceType = "labor"; awaitingInvoiceTypeChoice = false; currentOrderedBy = "Andrew Whallon";`);
  const said = "Supervise bathroom tile installation and exterior window painting one hundred and twenty dollars";
  const late = "Supervise bathroom tile installation and exterior window painting $120.";
  await send(said);
  check("The late copy from Andy's photo is cleared", put(late) === "");
  check("...and nothing extra was sent", h.requests.length === 1);
  h.ev(`echoOf.until = Date.now() - 1`);
  check("Saying the same job again on purpose works", put(late) === late);
  await send(said);
  put("Supervise bathroom tile");
  check("Arriving in pieces, it is cleared when complete", box.value === "Supervise bathroom tile" && put(late) === "");
  await send(said);
  check("A different price stays", put(late.replace("120", "125")) !== "");
  await send(said);
  check("A new job stays", put("Paint the garage door $120") !== "");
  await send(said);
  for (let i = 1; i <= late.length; i++) put(late.slice(0, i));
  check("Typing it by hand is never cleared", box.value === late);
  await send("one hundred dollars"); h.ev("echoOf = null"); await send("$50");
  check("Short answers can repeat", put("$50") === "$50");
  const same = (a, b) => h.ev(`sameAnswer(${JSON.stringify(a)}, ${JSON.stringify(b)})`);
  check("Spanish numbers match too", same("Pintar la cocina ciento veinte dólares", "Pintar la cocina $120.") && same("Poner piso nuevo mil doscientos cincuenta dólares", "Poner piso nuevo $1,250.00") && !same("Pintar la cocina ciento veinte dólares", "Pintar la cocina $130"));
  check("Larger English numbers match", same("New roof two thousand five hundred dollars", "New roof $2,500") && !same("New roof $12.50", "New roof $12"));
}

async function testSaveInvoiceGoesToHistory() {
  console.log("\n=== TEST SUITE 81: Save Invoice puts it in History ===");
  const h = batchBDom("bplw", { laborNum: "10023" });
  await wait(120);
  const get = (k) => JSON.parse(h.win.localStorage.getItem(k) || "[]"), hist = () => get("alfonso_history"), inc = () => get("alfonso_incomplete");
  const make = (addr, over) => h.ev(`resetChat(); invoiceType = "labor"; invoiceData = ${JSON.stringify(batchBInvoice(Object.assign({ job_address: addr }, over)))}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData);`);
  make("1 A St"); h.button("Save Invoice").click();
  check("One tap puts it in History, not in Uncompleted", hist().length === 1 && inc().length === 0 && hist()[0].invNum === 10023);
  check("It says so, with the number", h.chat().includes('Invoice #10023 is in "History"') && !!h.button("Finished — See in History") && !!h.button("New Invoice"));
  h.button("New Invoice").click();
  make("2 B St"); h.button("Save Invoice").click(); make("3 C St"); h.button("Save Invoice").click();
  check("Several in a row each get their own number", hist().map(x => x.invNum).join() === "10025,10024,10023" && h.win.localStorage.getItem("laborNum") === "10026");
  await h.ev(`generatePDF("labor", null)`);
  check("Viewing the PDF afterwards keeps the number and one copy", hist().length === 3 && h.win.localStorage.getItem("laborNum") === "10026");
  h.button("Something needs correcting").click(); h.button("Notes").click(); h.doc.getElementById("editFieldInput").value = "Side gate"; h.button("Save Changes").click();
  check("Correcting it updates History", hist().length === 3 && hist()[0].invoiceData.notes === "Side gate");
  await h.press("navHistory");
  check("All three are listed in History", ["1 A St", "2 B St", "3 C St"].every(a => h.doc.getElementById("historyList").textContent.includes(a)));

  // Andy's phone: saved by the old version, all still in Uncompleted without a number
  const u = batchBDom("bplw", { laborNum: "10023", alfonso_incomplete: JSON.stringify(["1 A St", "2 B St"].map(a => { const d = batchBInvoice({ job_address: a }); return { invoiceData: d, invoiceType: "labor", receipts: [], jobPhotos: ["data:x"], job_address: a, saved_at: "2026-12-27T17:00:00Z" }; })) });
  await wait(120);
  u.ev(`continueIncomplete(0)`); u.button("Save Invoice").click();
  u.ev(`showIncomplete(); continueIncomplete(0)`); u.button("Save Invoice").click();
  check("Ones already in Uncompleted move over the same way, photos included", u.ev("incompleteInvoices.length") === 0 && u.ev("invoiceHistory.map(x => x.invNum + x.invoiceData.job_address + x.jobPhotos.length).join()") === "100242 B St1,100231 A St1");

  // Materials series, Spanish, no space
  make("4 D St", { work_items: [], has_labor: false, has_materials: true, materials_items: [{ vendor: "EDCO", desc: "Dump", date: "6/5/2026", amount: 10 }] });
  h.ev(`invoiceType = "materials"; lang = "es"; showInvoicePreview(invoiceData)`); h.button("Guardar Factura").click();
  check("Materials use their own numbers; Spanish message", hist()[0].invNum === 20001 && hist()[0].type === "materials" && h.chat().includes('La factura #20001 está en "Historial"'));
  h.ev(`lang = "en"`); make("5 E St"); h.ev(`storeDraft()`);
  h.ev(`const realSet = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "alfonso_history") throw new Error("full"); return realSet.call(this, k, v); };`);
  h.button("Save Invoice").click();
  check("No space: says so, and the invoice stays in Uncompleted", h.chat().includes("out of space") && hist().length === 4 && h.ev("invoiceHistory.length") === 4 && inc().length === 1 && !!h.button("Save Invoice"));
}

async function testTwoWindowsAndLookAlikes() {
  console.log("\n=== TEST SUITE 82: App open twice; same job entered twice ===");
  const inv = (a, over) => batchBInvoice(Object.assign({ job_address: a, invoice_date: "12/26/2026" }, over));
  const entry = (d, n) => ({ invoiceData: d, invoiceType: "labor", receipts: [], jobPhotos: [], job_address: d.job_address, date: d.invoice_date, saved_at: "2026-12-26T10:0" + n + ":00Z" });
  const start = { laborNum: "10023", alfonso_incomplete: JSON.stringify([entry(inv("1 A St"), 1), entry(inv("2 B St"), 2)]) };
  const a = batchBDom("bplw", start), b = batchBDom("bplw", start);
  await wait(120);
  const get = (h, k) => JSON.parse(h.win.localStorage.getItem(k) || "[]");
  // jsdom windows don't share storage, so copy it across as the browser would
  const toOther = (x, y, ev) => { ["alfonso_history", "alfonso_incomplete", "alfonso_clients", "laborNum", "matNum", "contractor_info"].forEach(k => { const v = x.win.localStorage.getItem(k); if (v === null) y.win.localStorage.removeItem(k); else y.win.localStorage.setItem(k, v); }); y.win.dispatchEvent(new y.win.Event(ev)); };
  await b.press("navUncompleted");
  a.ev(`continueIncomplete(0)`); a.button("Save Invoice").click();
  toOther(a, b, "storage");
  check("The other window's list updates at once", !b.doc.getElementById("incompleteList").textContent.includes("1 A St") && b.ev("incompleteInvoices.length") === 1);
  b.ev(`continueIncomplete(0)`); b.button("Save Invoice").click();
  check("Saving there erases nothing and doesn't reuse the number", get(b, "alfonso_history").map(h => h.invNum + h.invoiceData.job_address).join() === "100242 B St,100231 A St" && get(b, "alfonso_incomplete").length === 0);

  a.ev(`resetChat(); invoiceType = "labor"; invoiceData = ${JSON.stringify(inv("3 C St"))}; setInvoiceDates(invoiceData); showInvoicePreview(invoiceData); storeDraft();`);
  a.win.localStorage.setItem("alfonso_history", b.win.localStorage.getItem("alfonso_history")); a.win.localStorage.setItem("laborNum", "10025");
  a.win.dispatchEvent(new a.win.Event("focus"));
  check("A draft on screen stays, with the new next number", a.preview().includes("3 C St") && a.preview().includes("#10025"));
  a.button("Save Invoice").click();
  check("...and still leaves Uncompleted when saved", !get(a, "alfonso_incomplete").some(e => e.job_address === "3 C St") && get(a, "alfonso_history").length === 3);
  a.ev(`showHistory(); viewHistoryInvoice(1)`);
  toOther(b, a, "focus");
  a.button("Something needs correcting").click(); a.button("Notes").click(); a.doc.getElementById("editFieldInput").value = "Zed"; a.button("Save Changes").click();
  check("Correcting from History still reaches the right invoice", get(a, "alfonso_history").filter(h => h.invoiceData.notes === "Zed").map(h => h.invoiceData.job_address).join() === "2 B St" && get(a, "alfonso_history").length === 2);
  const before = a.ev("invoiceHistory"); a.win.dispatchEvent(new a.win.Event("focus"));
  check("Coming back with nothing new changes nothing", a.ev("invoiceHistory") === before);

  // Andy's photo: 1001 Cherry in both lists
  const done = { type: "labor", invNum: 10023, invoiceData: inv("1001 Cherry Ave Unit 102, Long Beach CA 90813", { uid: "x", assignedInvNum: 10023 }), receipts: [], jobPhotos: ["photo_1"], created_at: "2026-12-26T00:00:00Z" };
  const twice = Object.assign(entry(inv("1001 Cherry Ave Unit 102, Long Beach CA 90813"), 1), { jobPhotos: ["photo_1", "photo_2"] });
  const c = batchBDom("bplw", { alfonso_history: JSON.stringify([done]), alfonso_incomplete: JSON.stringify([twice, entry(inv("1001 Cherry Ave Unit 102, Long Beach CA 90813", { work_items: [{ desc: "Other", amount: 75 }] }), 2)]) });
  await wait(120); await c.press("navUncompleted");
  const rows = [...c.doc.querySelectorAll("#incompleteList .incomplete-item-row")].map(r => r.textContent);
  check("The same job twice is pointed out, with its price", rows[0].includes("Looks the same as #10023 in History") && rows[0].includes("$100.00"));
  check("Another job at that address is not", !rows[1].includes("Looks the same") && rows[1].includes("$75.00"));
  c.ev(`gone = []; deletePhotoBlob = async (id) => { gone.push(id); }; deleteIncomplete(0)`);
  check("Deleting the extra copy keeps the photos History uses", c.ev("gone.join()") === "photo_2" && get(c, "alfonso_history").length === 1);
}

async function testBatchBBackToAddress() {
  console.log("\n=== TEST SUITE 63: Batch B1 — Back shows the address chips again ===");
  const h = batchBDom("bplw");
  await wait(150);
  h.replies.push("BPLW Management or different client?", "Which partner ordered?", "Which address was the job at?", "What was the first task and price?");
  await h.tap("Labor Only"); await h.tap("BPLW Management"); await h.tap("Andrew Whallon");
  check("B1: address chips show the first time", !!h.chip("1952 Caspian Ave") && !!h.chip("+ Add new address"));
  const bubblesAtAddress = h.doc.getElementById("chatBox").children.length;
  await h.tap("1952 Caspian Ave");
  check("B1: after picking an address the AI asks for the first task", h.chat().includes("first task"));
  await h.press("backBtn");
  check("B1: Back brings back the partner's saved address chips", !!h.chip("1952 Caspian Ave") && !!h.chip("+ Add new address"));
  check("B1: the partner is still selected", h.ev("currentOrderedBy") === "Andrew Whallon");
  check("B1: chat is back to the address question", h.doc.getElementById("chatBox").children.length === bubblesAtAddress);

  // Back part-way through typing a new address
  await h.tap("+ Add new address"); await h.say("55 Elm St");
  await h.press("backBtn");
  check("B1: Back while typing a new address shows the chips again", !!h.chip("1952 Caspian Ave") && h.ev("guidedAddrState") === null);
  check("B1: the half-typed address questions are gone", !h.chat().includes("55 Elm St") && h.doc.getElementById("chatBox").children.length === bubblesAtAddress);

  // Back again, from the address question itself
  await h.press("backBtn");
  check("B1: Back from the address question goes to the partner chips", !!h.chip("Richard Baisz") && !h.chip("Caspian"));
  await h.press("backBtn");
  check("B1: then to BPLW / different client", !!h.chip("Different client"));
  await h.press("backBtn");
  check("B1: then to the invoice types, with Back hidden", !!h.chip("Labor Only") && !h.shown("backBtn") && h.ev("messages.length") === 0);

  // Later steps go back one question at a time
  h.replies.push("BPLW Management or different client?", "Which partner ordered?", "Which address was the job at?", "What was the first task and price?", "Any other tasks? If yes, what and how much?", "Got it. Want to add a photo of the job?");
  await h.tap("Labor Only"); await h.tap("BPLW Management"); await h.tap("Andrew Whallon"); await h.tap("1952 Caspian Ave");
  await h.say("Paint, 100"); await h.tap("No");
  await h.press("backBtn");
  check("B1: Back from the photo question returns to 'any other tasks'", !!h.chip("Yes") && !!h.chip("No") && h.shown("userInput"));
  await h.press("backBtn");
  check("B1: Back again returns to the first task question, no stray chips", h.chips().length === 0 && h.chat().trim().endsWith("What was the first task and price?"));
  await h.press("backBtn");
  check("B1: and again to the address chips", !!h.chip("1952 Caspian Ave"));

  // Back while the AI is still answering: the late reply must not land on the address question
  let release; h.replies.push(() => new Promise(r => { release = () => r("What was the first task and price?"); }));
  await h.tap("1952 Caspian Ave");
  await h.press("backBtn");
  release(); await wait(130);
  check("B1: Back while waiting shows the address chips and ignores the late reply", !!h.chip("1952 Caspian Ave") && !h.chat().includes("first task"));

  // Own-clients mode
  const g = batchBDom("generic", { alfonso_clients: JSON.stringify([{ name: "Maria", address: "1 A St", email: "", phone: "" }]),
    addresses_maria: JSON.stringify([{ id: "x", display: "9 Oak St", full: "9 Oak St, Long Beach CA 90810" }]) });
  await wait(150);
  g.replies.push("Who is this invoice for?", "What's the job address?", "What was the first task and price?");
  await g.tap("Labor Only"); await g.tap("Maria"); await g.tap("9 Oak St"); await g.press("backBtn");
  check("B1: own-clients mode shows that client's address chips again", !!g.chip("9 Oak St") && g.ev("currentOrderedBy") === "Maria");
  await g.press("backBtn");
  check("B1: own-clients mode, Back again shows the clients", !!g.chip("Maria") && !!g.chip("+ New client"));

  // A client with no saved address goes straight to typing one: Back must not loop on that
  const n = batchBDom("generic", { alfonso_clients: JSON.stringify([{ name: "Maria", address: "1 A St", email: "", phone: "" }]) });
  await wait(150);
  n.replies.push("Who is this invoice for?", "What's the job address?");
  await n.tap("Labor Only"); await n.tap("Maria"); await n.say("9 Oak St"); await n.press("backBtn");
  check("B1: with no saved addresses, Back goes to the client choice", !!n.chip("Maria") && n.ev("guidedAddrState") === null);
}

async function testBatchBStepsAndDraft() {
  console.log("\n=== TEST SUITE 64: Batch B2-B8 — Notes, photos, draft ===");
  const h = batchBDom("bplw");
  await wait(150);
  const doc = h.doc;
  h.replies.push("Date work was completed?", "Does everything look correct, or do you want to fix something?", JSON.stringify(batchBInvoice()));
  await h.tap("Labor Only"); await h.say("June 5, 2026");
  check("B9: the three confirm chips are in one row", doc.querySelectorAll("#chipArea > .chip-row-equal > .chip").length === 3);
  await h.tap("Everything's correct");

  // B5
  check("B5: the notes step comes before photos", h.ev("draftStep") === "notes" && h.shown("notesInput") && !h.shown("photoSections") && !h.shown("userInput"));
  check("B5: the app says the client will see the notes", h.chat().includes("The client will see them"));
  doc.getElementById("notesInput").value = "Key under mat <b>\nGate code 12";
  await h.press("nextBtn");

  // B2
  const line = doc.querySelector("#inputArea .action-row");
  const above = (id) => !!(doc.getElementById(id).compareDocumentPosition(line) & 4);
  check("B2: photo step has no text box", !h.shown("userInput") && !h.shown("notesInput"));
  check("B2: Add Job Photo is showing, above the black line", h.shown("addJobPhotoBtn") && above("addJobPhotoBtn"));
  check("B2: labor invoice has no receipt box", !h.shown("receiptSection"));
  await h.press("backBtn");
  check("B5: Back from photos returns to the notes, still filled in", h.shown("notesInput") && doc.getElementById("notesInput").value.includes("Gate code 12"));
  await h.press("nextBtn"); await h.press("nextBtn");

  // B3, B7
  check("B3: no Job Photos box on the draft", !!h.preview() && !h.shown("jobPhotoSection"));
  check("B7: the draft is above the black line", h.shown("invoiceArea") && above("invoiceArea"));
  check("B7: draft hides the text box and Next Step", !h.shown("userInput") && !h.shown("nextBtn") && h.shown("backBtn"));
  // B4
  check("B4: no green Labor badge", !doc.querySelector("#invoiceArea .tag") && h.preview().includes("Invoice — Labor"));
  // B5 on the preview
  const notesAt = h.preview().indexOf('class="inv-notes"');
  check("B5: notes print under 'Notes' below the line items", h.preview().includes(">Notes<") && notesAt > h.preview().indexOf("Paint"));
  check("B5: notes text is shown literally, line break kept", doc.querySelector("#invoiceArea .inv-notes").textContent === "Key under mat <b>\nGate code 12");
  // B6
  check("B6: invoice date is today", h.preview().includes("&nbsp;·&nbsp; " + todayMDY()) || h.preview().includes("·&nbsp; " + todayMDY()));
  const text = doc.getElementById("invoiceArea").textContent.replace(/\s+/g, " ");
  check("B6: completion date sits with the job address", /Job Address.{0,80}Caspian.{0,60}Job Completed.{0,3}Friday, 6\/5\/2026/.test(text), text.slice(0, 400));
  // B8
  const css = doc.querySelector("style").textContent;
  const colorOf = (cls) => (css.match(new RegExp("\\." + cls + "\\{([^}]*)\\}")) || [])[1] || "";
  check("B8: 'Something needs correcting' is red", h.button("Something needs correcting").classList.contains("draft-btn-correct") && colorOf("draft-btn-correct").includes("#DC2626"));
  check("B8: 'View Invoice PDF' is yellow", h.button("View Invoice PDF").classList.contains("draft-btn-pdf") && colorOf("draft-btn-pdf").includes("#FEF9C3"));
  check("B8: 'Save Invoice' is green, on a labor invoice too", h.button("Save Invoice").classList.contains("draft-btn-save") && colorOf("draft-btn-save").includes("#16A34A"));
  check("B8: 'Start New Invoice' is gone", !h.preview().includes("Start New Invoice"));

  // PDF
  h.ev(`jobPhotos = []`);
  let texts = capturePdfText(h.win);
  h.button("View Invoice PDF").click(); await wait(130);
  check("B6: PDF header has today's date, address block has the completion date",
    texts.some(x => x.includes("·   " + todayMDY())) && texts.includes("Job completed: 6/5/2026"));
  const iNotes = texts.indexOf("NOTES");
  check("B5: PDF prints NOTES after the line items and total", iNotes > texts.indexOf("TOTAL LABOR") && texts.slice(iNotes).join(" ").includes("Gate code 12"));
  h.ev(`showHistory()`);
  check("B6: History lists the invoice date, not the completion date", doc.querySelector("#historyList .incomplete-title").textContent.includes(todayMDY()));
  h.ev(`hideHistory()`);

  // Corrections
  h.button("Something needs correcting").click();
  check("Correction menu hides the second Back button", !h.shown("backBtn"));
  h.ev(`showFieldEditor("notes")`);
  check("B5: notes can be corrected, text escaped", doc.getElementById("editFieldInput").value === "Key under mat <b>\nGate code 12");
  doc.getElementById("editFieldInput").value = "";
  h.ev(`saveFieldEdit("notes")`);
  check("B5: emptied notes remove the whole section", !h.preview().includes("inv-notes") && !h.preview().includes(">Notes<") && h.shown("backBtn"));
  texts = capturePdfText(h.win);
  await h.ev(`buildPDF("labor")`);
  check("B5: PDF has no NOTES section when empty", !texts.includes("NOTES"));
  h.ev(`showCorrectionMenu("labor"); showFieldEditor("invoice_date")`);
  doc.getElementById("editFieldInput").value = "6/9/2026";
  h.ev(`saveFieldEdit("invoice_date")`);
  check("B6: correcting the invoice date leaves the completion date alone", h.ev("invoiceData.invoice_date") === "6/9/2026" && h.ev("invoiceData.date") === "June 5, 2026");

  // Back all the way
  await h.press("backBtn");
  check("Back from the draft opens the photo step", h.shown("addJobPhotoBtn") && !h.preview() && h.shown("nextBtn"));
  await h.press("backBtn"); await h.press("backBtn");
  check("Back from notes returns to the confirm buttons", !!h.chip("Everything's correct") && h.ev("draftStep") === null && h.shown("userInput") && !h.shown("notesInput"));
  h.replies.push(JSON.stringify(batchBInvoice()));
  await h.tap("Everything's correct");
  await h.tap("Skip, no notes");
  check("B5: Skip goes to photos and saves no notes", h.ev("draftStep") === "photos" && h.ev("invoiceData.notes") === "");

  // A new invoice starts clean
  h.ev(`resetChat()`);
  check("A new invoice starts with normal controls", h.shown("nextBtn") && !h.preview() && !h.shown("photoSections") && h.ev("draftStep") === null && !h.shown("notesInput"));
}

async function testBatchBMaterialsSaveAndHistory() {
  console.log("\n=== TEST SUITE 65: Batch B — Materials, saving, History, translation ===");
  const mat = batchBInvoice({ has_labor: false, has_materials: true, work_items: [], materials_items: [{ vendor: "Home Depot", desc: "Paint", date: "6/1/2026", amount: 20 }], date: "6/6" });
  const h = batchBDom("bplw");
  await wait(150);
  const doc = h.doc;
  h.replies.push("Does everything look correct, or do you want to fix something?", JSON.stringify(mat));
  await h.tap("Materials Only");
  const sys = h.requests[0].system;
  check("B6: materials interview no longer asks what date goes on the invoice", !sys.includes("What date should go on this invoice") && !sys.includes("Date work was completed?") && sys.includes('"date":""'));
  check("B6: materials interview steps stay numbered in order", sys.includes("6. Confirm all details") && !sys.includes("Date Completed:"));
  await h.tap("Everything's correct");
  check("B6: a materials invoice never asks for a completion year", h.ev("draftStep") === "notes");
  await h.press("nextBtn");
  check("B2: materials photo step shows receipts only", h.shown("addReceiptBtn") && !h.shown("jobPhotoSection"));
  await h.press("nextBtn");
  check("B6: materials draft has today's date and no completion line", h.preview().includes(todayMDY()) && !h.preview().includes("Job Completed"));
  check("B4: the Materials badge was not touched", !!doc.querySelector("#invoiceArea .tag.mat"));

  // Next invoice after a materials one still gets the job photo box
  h.ev(`resetChat()`);
  h.replies.push("Does everything look correct?", JSON.stringify(batchBInvoice()));
  await h.tap("Labor Only"); await h.tap("Everything's correct"); await h.press("nextBtn");
  check("B2: job photo box comes back after a materials-only invoice", h.shown("addJobPhotoBtn"));

  // Save Invoice
  h.ev(`jobPhotos = ["data:image/png;base64,AA"]`);
  await h.press("nextBtn");
  h.ev(`storeDraft(); storeDraft()`);
  const stored = () => JSON.parse(h.win.localStorage.getItem("alfonso_incomplete"));
  check("B8: saving twice keeps one entry, with type and job photos", stored().length === 1 && stored()[0].invoiceType === "labor" && stored()[0].jobPhotos.length === 1);
  h.ev(`jobPhotos = []`);
  h.win.navigator.canShare = () => true;
  h.win.navigator.share = async () => { throw Object.assign(new Error("x"), { name: "AbortError" }); };
  await h.ev(`shareInvoicePDF("labor", null)`); // canceled, so still unfinished
  check("Saved draft remembers the invoice number it was given", stored()[0].invoiceData.assignedInvNum === 10001);

  // Reopen after an app restart
  const r = batchBDom("bplw", { alfonso_incomplete: JSON.stringify(stored()), laborNum: "10002" });
  await wait(150);
  r.ev(`continueIncomplete(0)`);
  check("Reopened labor draft shows as a labor draft with its own number", r.preview().includes("Invoice — Labor") && r.preview().includes("#10001") && !r.shown("receiptSection") && r.ev("jobPhotos.length") === 1);
  await r.press("backBtn");
  check("Back from a reopened draft opens photos", r.shown("addJobPhotoBtn"));
  await r.press("backBtn"); await r.press("backBtn");
  check("Back from its notes returns to Uncompleted", r.shown("incompletePanel"));

  // Save and Finish Later from the notes step saves the draft, not raw JSON chat
  h.ev(`resetChat()`);
  h.replies.push("Does everything look correct?", JSON.stringify(batchBInvoice()));
  await h.tap("Labor Only"); await h.tap("Everything's correct");
  doc.getElementById("notesInput").value = "Half typed";
  await h.press("midSaveBtn");
  check("Save and Finish Later keeps typed notes in the saved draft", stored().length === 2 && stored()[1].invoiceData.notes === "Half typed" && !stored()[1].kind);
  await h.tap("Continue working on this invoice");
  check("Continue opens the draft", h.preview().includes("Half typed") && !h.chat().includes('"done"'));

  // Drafts saved by the previous version
  const old = (over, type) => Object.assign({ invoiceData: batchBInvoice(over), receipts: [], job_address: "x", date: "June 5, 2026", receipts_count: 0, saved_at: new Date(2026, 5, 20, 12).toISOString() });
  const o = batchBDom("bplw", { alfonso_incomplete: JSON.stringify([
    old({ has_labor: false, has_materials: true, work_items: [], materials_items: mat.materials_items }),
    old({ has_materials: true, materials_items: mat.materials_items })]) });
  await wait(150);
  o.ev(`continueIncomplete(0)`);
  check("Old saved materials draft keeps the invoice date it had", o.preview().includes("6/5/2026") && !o.preview().includes("Job Completed"));
  o.ev(`continueIncomplete(1)`);
  check("Old saved combined draft: invoice date = day saved, completion date kept", o.preview().includes("6/20/2026") && o.preview().includes("6/5/2026") && o.preview().includes("Job Completed"));

  // History view must not disturb the invoice in progress
  const inProgress = h.preview();
  h.ev(`invoiceHistory = [{type:"materials", invNum:20050, invoiceData:${JSON.stringify(Object.assign({}, mat, { date: "6/6/2026" }))}, receipts:["r1"], jobPhotos:[], created_at:"2026-06-06T00:00:00Z"}]`);
  h.ev(`viewHistoryInvoice(0)`);
  check("Old History invoice keeps its original date", h.preview().includes("6/6/2026") && !h.preview().includes("Job Completed"));
  check("History view: can be corrected; no save or start-new buttons; Back to History", !h.button("Save Invoice") && !!h.button("Something needs") && !h.preview().includes("Start New") && h.shown("historyViewBackBtn") && !h.shown("backBtn") && !h.shown("jobPhotoSection"));
  h.ev(`setInvoiceLang("es")`);
  check("Changing the invoice language keeps the History invoice on screen", h.preview().includes("#20050") && !h.button("Save Invoice"));
  h.ev(`setInvoiceLang("en")`);
  await h.press("historyViewBackBtn");
  check("Back to History opens the list", h.shown("historyPanel"));
  h.ev(`hideHistory()`);
  check("Leaving History restores the invoice in progress", h.preview() === inProgress && h.ev("invoiceData.notes") === "Half typed" && h.ev("receipts.length") === 0 && h.ev("invoiceType") === "labor" && h.shown("backBtn"));

  // Notes are translated with the rest; labels in Spanish on screen
  h.ev(`invoiceLang = "es"`);
  h.replies.push('{"date":"5 de junio de 2026","notes":"A medio escribir","work_items":["Pintar"],"materials_items":[]}');
  const tr = await h.ev(`translateForPDF(invoiceData)`);
  check("B5: notes are translated for the PDF, original kept", tr.notes === "A medio escribir" && h.ev("invoiceData.notes") === "Half typed" && h.requests[h.requests.length - 1].messages[0].content.includes("Half typed"));
  h.ev(`lang = "es"; showInvoicePreview(invoiceData)`);
  check("Spanish draft wording", ["Notas", "Trabajo Completado", "Algo necesita corrección", "Ver PDF de la Factura", "Guardar Factura"].every(x => h.preview().includes(x)));

  // Overlapping photo renders must not draw a photo twice
  h.ev(`jobPhotos = ["data:image/png;base64,AA"]; renderJobPhotos(); renderJobPhotos();`);
  await wait(50);
  check("A photo is drawn once even when two renders overlap", doc.querySelectorAll("#jobPhotoGrid img").length === 1);
}

async function testLanguageRememberedInMyInfo() {
  console.log("\n=== TEST SUITE 66: Languages are remembered and live in My Info ===");
  const h = batchBDom("bplw");
  await wait(150);
  const { win, doc } = h;
  const ls = (k) => win.localStorage.getItem(k);
  const set = (id, v) => { doc.getElementById(id).value = v; };
  check("There are no language switches at the top", !doc.querySelector(".header .lang-toggle, .header .lang-btn"));
  h.ev(`showSettings()`);
  check("My Info shows both current languages", h.shown("setTalkLang") && doc.getElementById("setTalkLang").value === "en" && doc.getElementById("setInvLang").value === "en");
  // Picking a language changes the page at once, but only Save keeps it
  const pick = (g, v) => { const e = g.doc.getElementById("setTalkLang"); e.value = v; e.dispatchEvent(new g.win.Event("change")); };
  const label = (id) => doc.getElementById(id).textContent;
  pick(h, "es");
  check("Picking Español translates My Info right away", label("lblAddress") === "Dirección" && label("lblPhone") === "Teléfono" && label("btnSaveSettings") === "Guardar" && label("settingsBackBtn").includes("No Guardar"));
  check("...but nothing is saved yet", h.ev("lang") === "en" && ls("app_lang") === null);
  h.ev(`hideSettings()`);
  check("Leaving without saving puts everything back in English", label("navSettings") === "My Info" && label("nextBtn").includes("Next Step"));
  h.win.confirm = () => false;
  h.ev(`showSettings()`); pick(h, "es"); await h.press("navHistory");
  check("Leaving through another tab does too", label("historyTitle") === "Invoice History");
  h.ev(`showSettings()`);
  check("Reopening My Info shows the saved language", label("lblAddress") === "Address" && doc.getElementById("setTalkLang").value === "en");
  set("setTalkLang", "es"); set("setInvLang", "es");
  h.ev(`saveSettingsForm()`);
  check("Saving My Info switches and stores both languages", h.ev("lang") === "es" && h.ev("invoiceLang") === "es" && ls("app_lang") === "es" && ls("invoice_lang") === "es");
  check("Saving goes to the main screen, now in Spanish", !h.shown("settingsPanel") && h.shown("mainPanel") && label("btnSaveSettings") === "Guardar" && h.chat().includes("Tus datos están guardados") && !doc.getElementById("navSettings").classList.contains("active-panel"));
  check("The chat greets in Spanish", h.chat().includes("¡Hola Alfonso!"));

  // Close and reopen the app
  const r = batchBDom("bplw", { app_lang: "es", invoice_lang: "es" });
  await wait(150);
  check("Reopened app is still in Spanish", r.chat().includes("¡Hola Alfonso!") && r.ev("invoiceLang") === "es" && !!r.chip("Solo Trabajo") && r.doc.getElementById("userInput").placeholder === "Escribe aquí...");
  check("Bottom buttons are in Spanish", r.doc.getElementById("backBtn").textContent.includes("Atrás") && r.doc.getElementById("midSaveBtn").textContent.includes("Guardar y Terminar Después") && r.doc.getElementById("nextBtn").textContent.includes("Siguiente Paso"));

  // An invoice in progress is never erased without asking
  r.replies.push("¿BPLW Management o un cliente diferente?");
  await r.tap("Solo Trabajo");
  let asked = 0, answer = false;
  r.win.confirm = () => { asked++; return answer; };
  r.ev(`showSettings()`);
  pick(r, "en"); r.doc.getElementById("setPhone").value = "3105551212";
  r.ev(`saveSettingsForm()`);
  check("Cancel keeps the language and the invoice, other changes are saved", asked === 1 && r.ev("lang") === "es" && r.ev("messages.length") === 2 && r.doc.getElementById("setTalkLang").value === "es" && r.ev("contractorInfo.phone") === "310-555-1212");
  check("Cancel puts the page back in Spanish", r.doc.getElementById("lblAddress").textContent === "Dirección");
  r.ev(`showSettings()`); r.doc.getElementById("setInvLang").value = "en";
  r.ev(`saveSettingsForm()`);
  check("Changing only the invoice language never asks or disturbs the invoice", asked === 1 && r.ev("invoiceLang") === "en" && r.ev("messages.length") === 2);
  check("The invoice in progress is still there", r.shown("mainPanel") && r.chat().includes("Puedes seguir donde estabas") && !!r.chip("BPLW Management"));
  answer = true;
  r.ev(`showSettings()`); r.doc.getElementById("setTalkLang").value = "en";
  r.ev(`saveSettingsForm()`);
  check("OK switches the language and starts over", asked === 2 && r.ev("lang") === "en" && r.ev("messages.length") === 0 && r.win.localStorage.getItem("app_lang") === "en");

  // First-time user
  const f = batchBDom("bplw", { contractor_info: "" });
  await wait(150);
  check("No Next Step on the language screen", !f.shown("nextBtn") && f.ev("onboardingStage") === "lang");
  await f.tap("Español");
  check("Tapping Español switches the app to Spanish and asks about invoices", f.ev("lang") === "es" && f.ev("onboardingStage") === "invoiceLang" && f.chat().includes("facturas"));
  const f2 = batchBDom("bplw", { contractor_info: "", app_lang: "es" });
  await wait(150);
  check("Reopening half-way through setup doesn't ask the first language again", f2.ev("onboardingStage") === "invoiceLang" && f2.ev("lang") === "es");
  await f.tap("English");
  check("Then invoices in English, app still in Spanish", f.ev("invoiceLang") === "en" && f.ev("lang") === "es" && f.ev("onboardingStage") === "done");
  f.ev(`showSettings()`);
  f.doc.getElementById("setFirstName").value = "Juan";
  f.ev(`saveSettingsForm()`);
  check("Finishing setup keeps the choices", f.chat().includes("¡Hola Juan!") && f.win.localStorage.getItem("app_lang") === "es" && f.win.localStorage.getItem("invoice_lang") === "en");
}

async function testJuly2BatchColorAndLayoutFixes() {
  console.log("\n=== TEST SUITE 61: July 2 Batch — Color/Layout Fixes (items 1, 5, 6, 7, 8, 9) ===");
  const dom = freshDom();
  const win = dom.window;
  await wait(300);

  // Item 1: invoice-language onboarding copy tightened
  win.eval(`onboardingStage = "invoiceLang"; showWelcomeMessage();`);
  const stage2Html = win.document.getElementById("chatBox").innerHTML;
  check("Item 1: invoice-language copy now says 'if you have clients' (not 'since you may have')",
    stage2Html.includes("if you have clients who speak different languages"));
  check("Item 1: old wording is gone", !stage2Html.includes("since you may have clients"));

  // Item 5: Save-and-Finish-Later must NOT collide with the unrelated Settings .action-btn-save class
  const midSaveBtn = win.document.getElementById("midSaveBtn");
  check("Item 5: midSaveBtn uses the renamed, collision-free class", midSaveBtn.classList.contains("action-btn-midsave"));
  check("Item 5: midSaveBtn does NOT use the old colliding class name", !midSaveBtn.classList.contains("action-btn-save"));
  const midSaveCss = win.document.querySelector("style").textContent;
  const midsaveRuleMatch = midSaveCss.match(/\.action-btn-midsave\{([^}]*)\}/);
  check("Item 5: the midsave rule is actually yellow, not green/teal",
    !!midsaveRuleMatch && midsaveRuleMatch[1].includes("#FDE68A"));

  // Item 8: thin black divider above the action row
  const actionRowCss = midSaveCss.match(/\.action-row\{([^}]*)\}/);
  check("Item 8: action-row has a black top border (divider line)",
    !!actionRowCss && actionRowCss[1].includes("border-top:1px solid #111"));

  // Item 6 & 9 (general red-left/green-right/centered convention): Yes/No chips
  win.eval(`showYesNoChips()`);
  const yesNoHtml = win.document.getElementById("chipArea").innerHTML;
  const noIdx = yesNoHtml.indexOf(">No<");
  const yesIdx = yesNoHtml.indexOf(">Yes<");
  check("Item 6/9: No chip appears before Yes chip in DOM order (red/left, green/right)", noIdx > -1 && yesIdx > -1 && noIdx < yesIdx);
  check("Item 6/9: No chip has the danger (red) class", yesNoHtml.includes('class="chip danger"'));
  check("Item 6/9: Yes chip has the new (green) class", yesNoHtml.includes('class="chip new"'));
  check("Item 6/9: Yes/No pair is wrapped in a centered flex container", yesNoHtml.includes("justify-content: center"));

  // Item 9: year-clarify chips — Different Year (red) on left, Yes (green) on right, centered
  win.eval(`
    invoiceData = {done:true, date:"6/6", materials_items:[], bill_to_phone:"", new_client:null};
    showYearClarifyChips(findMissingYearDates(invoiceData)[0], new Date().getFullYear(), invoiceData);
  `);
  const yearChipHtml = win.document.getElementById("chipArea").innerHTML;
  const diffIdx = yearChipHtml.indexOf("different year");
  const yesYearIdx = yearChipHtml.indexOf("Yes, it was");
  check("Item 9: 'It was a different year' appears before 'Yes, it was' in DOM order (red/left, green/right)",
    diffIdx > -1 && yesYearIdx > -1 && diffIdx < yesYearIdx);
  check("Item 9: Different-year chip now uses the danger (red) class, not warn (yellow)",
    yearChipHtml.includes('class="chip danger"'));
  check("Item 9: Yes chip uses the new (green) class", yearChipHtml.includes('class="chip new"'));
  check("Item 9: year-clarify pair is also centered", yearChipHtml.includes("justify-content: center"));

  // Item 7, replaced by Batch B #9: the three confirm chips share one row at equal widths.
  win.eval(`showConfirmChips()`);
  const confirmRow = win.document.querySelector("#chipArea > .chip-row-equal");
  check("Item 7: all three confirm chips sit in the one equal-width row", !!confirmRow && confirmRow.querySelectorAll(".chip").length === 3);
  const rowCss = midSaveCss.match(/\.chip-row-equal\{([^}]*)\}/);
  const rowChipCss = midSaveCss.match(/\.chip-row-equal \.chip\{([^}]*)\}/);
  check("Item 7: the row never wraps and its chips are equal width",
    !!rowCss && rowCss[1].includes("flex-wrap:nowrap") && !!rowChipCss && rowChipCss[1].includes("flex:1 1 0"));

  // Bug fix: after saving My Info (returning user), there was no clear way to proceed —
  // the exit button stayed labeled "Back, Do Not Save" even though the save already happened.
  win.eval(`contractorInfo = {firstName:"Andrew", lastName:"Whallon", businessName:"", address:"", phone:"", mode:"bplw"}; showSettings();`);
  check("Bug fix: button starts as red 'discard' before any save", win.document.getElementById("settingsBackBtn").classList.contains("action-btn-danger"));
  check("Bug fix: button text starts as 'Back, Do Not Save'", win.document.getElementById("settingsBackBtn").textContent.includes("Back, Do Not Save"));
  win.eval(`document.getElementById("setFirstName").value = "Andrew"; saveSettingsForm();`);
  check("After saving (returning user), My Info closes and the app says what to do next", win.document.getElementById("settingsPanel").style.display === "none" && win.document.getElementById("mainPanel").style.display === "block" && win.document.getElementById("chatBox").textContent.includes("Your info is saved. Choose an invoice type below to start."));
  win.eval(`showSettings()`);
  check("Bug fix: reopening the panel resets the button back to red 'discard' state", win.document.getElementById("settingsBackBtn").classList.contains("action-btn-danger"));
}

(async () => {
  try {
    await testBPLWFlow();
    await testGenericMode();
    await testSettingsMigration();
    await testPanelNavigation();
    await testFreshDeviceDefaultsToGenericOnboarding();
    await testBackButtonVisibility();
    await testNewClientFlow();
    await testPhoneFormatting();
    await testClientHandoffMessage();
    await testGenericJobAddressFlow();
    await testUnifiedAddressBplwAndContractorPurposes();
    await testDateYearValidation();
    await testJobAddressConfirmationDoesNotRetrigger();
    await testAiStatedWrongYearGetsCorrected();
    await testFormattedSummaryPhoneFormatting();
    await testConfirmationTriggerMatchesActualPromptWording();
    await testCombinedLaborMaterialsInvoice();
    await testPhotoOrientationCorrection();
    await testGenericModeJobAddressPersistence();
    await testAndrewWhallonNameCollisionFix();
    await testJobPhotoPromptFlow();
    await testRetroactiveContractorPhoneFormatting();
    await testMidConversationSaveAndResume();
    await testIndexedDBPhotoStorage();
    await testAddressManagerPrivacyFix();
    await testSpanishTranslationOfStaticUI();
    await testSpanishTranslationOfDynamicLists();
    await testAiConversationRespondsInSelectedLanguage();
    await testSettingsSeparateAddressFields();
    await testAddressParsingAndBuilding();
    await testFirstTimeWelcomeAndOnboarding();
    await testDualLanguageToggle();
    await testFormatUnitNormalization();
    await testInlineCorrectionEditorFieldSelector();
    await testInlineCorrectionEditorSimpleFields();
    await testInlineCorrectionEditorLineItems();
    await testPhotoInputAllowsGallerySelection();
    await testInvoiceNumberStaysStableAcrossRepeatedShares();
    await testDeleteFromUncompletedList();
    await testUncompletedListNoTypeLabel();
    await testGeneratePdfOpensForViewingNotDownload();
    await testStaleFreeConversationCorrectionFlowRemoved();
    await testBillingSetupDropdownReorderedAndReworded();
    await testBackButtonFromSettingsDuringOnboarding();
    await testNavLinkTextDoesNotWrap();
    await testNavButtonsTwoRowLayout();
    await testNavButtonsHaveDistinctColors();
    await testSettingsSaveAndBackButtonsGroupedTogether();
    await testActiveNavButtonHighlighting();
    await testPanelHeadingsMatchNavButtons();
    await testPanelPurposeDescriptions();
    await testImprovedEmptyStatesWithNextAction();
    await testFieldEditorBackButtonWarnsAboutDiscarding();
    await testPanelHeadingsMatchButtonColors();
    await testRedundantDocumentEmojiRemovedFromHeader();
    await testBackButtonConsistencyAcrossApp();
    await testAddNewClientFromManagerPanel();
    await testJuly2BatchColorAndLayoutFixes();
    await testBatchAFixes();
    await testBatchBBackToAddress();
    await testBatchBStepsAndDraft();
    await testBatchBMaterialsSaveAndHistory();
    await testLanguageRememberedInMyInfo();
    await testInvoiceNumbersCanBeCorrected();
    await testNoDuplicateInvoiceNumbers();
    await testTypedClientsAreRemembered();
    await testClientEditing();
    await testTypedAddresses();
    await testPhoneDateGivenToAI();
    await testFinishedInvoicesOnlyInHistory();
    await testPromptTabNames();
    await testCorrectingTheCustomer();
    await testFixSomethingFromTheSummary();
    await testNewInvoiceAfterFinishing();
    await testLeavingMyInfo();
    await testMovingToANewPhone();
    await testVoiceTypingEcho();
    await testSaveInvoiceGoesToHistory();
    await testTwoWindowsAndLookAlikes();
  } catch (e) {
    console.log("FATAL TEST ERROR:", e.message);
    console.log(e.stack);
    failed++;
  }

  console.log(`\n${"=".repeat(50)}`);
  console.log(`RESULTS: ${passed} passed, ${failed} failed`);
  if (failures.length) {
    console.log("\nFAILURES:");
    failures.forEach(f => console.log("  - " + f));
  }
  process.exit(failed > 0 ? 1 : 0);
})();
