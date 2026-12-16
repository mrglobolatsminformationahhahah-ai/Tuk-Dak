(() => {
  "use strict";

  const STORAGE_KEYS = {
    THEME: "tuk_dak_theme_v1",
  };

  const AUTOSAVE_DELAY_MS = 320;
  const TOAST_DURATION_MS = 5000;
  const MAX_FILE_BYTES = 100 * 1024 * 1024;
  const TRASH_RETENTION_DAYS = 30;
  const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

  /** @type {Array<{id: string, title: string, body: string, pinned: boolean, createdAt: number, updatedAt: number, deletedAt?: number|null, attachments?: Array<{id: string, name: string, mimeType: string, size: number, category: string, kind: string, badge: string, label: string, createdAt: number}>}>} */
  let notes = [];
  let currentUser = null;
  let currentStorage = null;
  let currentFolder = "active"; // "active" | "trash"
  let activeNoteId = null;
  let searchQuery = "";
  let pendingConfirmAction = null; // { type: "soft-delete" | "perm-delete" | "empty-trash", noteId?: string }
  let pendingUndoAction = null; // { type: "soft-delete-note" | "remove-attachment", ... }
  let saveTimer = null;
  let toastTimer = null;
  let dragDepth = 0;

  // DOM References
  const authScreen = document.getElementById("authScreen");
  const closeAuthModalBtn = document.getElementById("closeAuthModalBtn");
  const authSlotPill = document.getElementById("authSlotPill");
  const authForm = document.getElementById("authForm");
  const authUsername = document.getElementById("authUsername");
  const authPasscodeField = document.getElementById("authPasscodeField");
  const authPasscode = document.getElementById("authPasscode");
  const authModeHint = document.getElementById("authModeHint");
  const authErrorMsg = document.getElementById("authErrorMsg");
  const authSubmitBtn = document.getElementById("authSubmitBtn");
  const newPrivateSlotBtn = document.getElementById("newPrivateSlotBtn");
  const renameSlotBtn = document.getElementById("renameSlotBtn");
  const slotStorageCard = document.getElementById("slotStorageCard");
  const slotStorageOwner = document.getElementById("slotStorageOwner");
  const slotStorageMeta = document.getElementById("slotStorageMeta");
  const privacyToggleBtn = document.getElementById("privacyToggleBtn");
  const slotStorageFill = document.getElementById("slotStorageFill");
  const slotStorageBreakdown = document.getElementById("slotStorageBreakdown");
  const slotLockInput = document.getElementById("slotLockInput");
  const saveSlotLockBtn = document.getElementById("saveSlotLockBtn");
  const clearSlotLockBtn = document.getElementById("clearSlotLockBtn");
  const existingSlotsWrap = document.getElementById("existingSlotsWrap");
  const existingSlotsList = document.getElementById("existingSlotsList");

  const appShell = document.getElementById("appShell");
  const currentUserBadge = document.getElementById("currentUserBadge");
  const searchInput = document.getElementById("searchInput");
  const clearSearchBtn = document.getElementById("clearSearchBtn");
  const activeFolderBtn = document.getElementById("activeFolderBtn");
  const trashFolderBtn = document.getElementById("trashFolderBtn");
  const activeFolderCount = document.getElementById("activeFolderCount");
  const trashFolderCount = document.getElementById("trashFolderCount");
  const trashBanner = document.getElementById("trashBanner");
  const emptyTrashBtn = document.getElementById("emptyTrashBtn");
  const notesListContainer = document.getElementById("notesListContainer");
  const emptyListState = document.getElementById("emptyListState");
  const emptyListTitle = document.getElementById("emptyListTitle");
  const emptyListSubtitle = document.getElementById("emptyListSubtitle");
  const sidebarStorageBtn = document.getElementById("sidebarStorageBtn");
  const sidebarStorageLabel = document.getElementById("sidebarStorageLabel");
  const sidebarPrivacyTag = document.getElementById("sidebarPrivacyTag");
  const sidebarStorageFill = document.getElementById("sidebarStorageFill");
  const noteCountEl = document.getElementById("noteCount");

  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const newNoteBtn = document.getElementById("newNoteBtn");
  const editorNewNoteBtn = document.getElementById("editorNewNoteBtn");
  const emptyNewNoteBtn = document.getElementById("emptyNewNoteBtn");
  const backToListBtn = document.getElementById("backToListBtn");
  const doneEditBtn = document.getElementById("doneEditBtn");

  const editorPane = document.querySelector(".editor-pane");
  const editorNavActions = document.getElementById("editorNavActions");
  const editorEmptyState = document.getElementById("editorEmptyState");
  const editorSurface = document.getElementById("editorSurface");
  const noteTimestampEl = document.getElementById("noteTimestamp");
  const noteTitleInput = document.getElementById("noteTitleInput");
  const noteBodyInput = document.getElementById("noteBodyInput");
  const saveStatusEl = document.getElementById("saveStatus");
  const recoverNoteBtn = document.getElementById("recoverNoteBtn");
  const copyNoteBtn = document.getElementById("copyNoteBtn");
  const downloadNoteBtn = document.getElementById("downloadNoteBtn");
  const attachFileBtn = document.getElementById("attachFileBtn");
  const inlineAttachBtn = document.getElementById("inlineAttachBtn");
  const quickAttachBar = document.getElementById("quickAttachBar");
  const quickAttachImageBtn = document.getElementById("quickAttachImageBtn");
  const quickAttachVideoBtn = document.getElementById("quickAttachVideoBtn");
  const quickAttachMsBtn = document.getElementById("quickAttachMsBtn");
  const quickAttachAnyBtn = document.getElementById("quickAttachAnyBtn");
  const emptyAttachImageBtn = document.getElementById("emptyAttachImageBtn");
  const emptyAttachVideoBtn = document.getElementById("emptyAttachVideoBtn");
  const emptyAttachMsBtn = document.getElementById("emptyAttachMsBtn");
  const uploadProgressWrap = document.getElementById("uploadProgressWrap");
  const uploadProgressLabel = document.getElementById("uploadProgressLabel");
  const uploadProgressPct = document.getElementById("uploadProgressPct");
  const uploadProgressFill = document.getElementById("uploadProgressFill");
  const fileAttachmentInput = document.getElementById("fileAttachmentInput");
  const DEFAULT_ACCEPT = fileAttachmentInput.getAttribute("accept") || "";
  const IMAGE_ACCEPT = "image/*,.heic,.heif,.avif,.webp,.tif,.tiff,.jfif";
  const VIDEO_ACCEPT = "video/*,.mp4,.webm,.mov,.m4v,.avi,.mkv,.ogv,.3gp,.3g2,.wmv,.asf,.flv,.mpeg,.mpg,.ts,.m2ts";
  const MS_ACCEPT =
    ".doc,.docx,.docm,.dotx,.dotm,.dot,.docb,.rtf,.xls,.xlsx,.xlsm,.xlsb,.xltx,.xltm,.xlt,.xla,.xlam,.xlk,.csv,.ppt,.pptx,.pptm,.ppsx,.ppsm,.pps,.potx,.potm,.pot,.ppa,.ppam,.one,.onetoc2,.pub,.vsd,.vsdx,.vsdm,.vssx,.vss,.vssm,.vst,.vstx,.vstm,.accdb,.mdb,.accde,.accdr,.accdt,.mpp,.msg,.oft,.xps,.oxps,.thmx,.odt,.ods,.odp";
  const detectedLinksBar = document.getElementById("detectedLinksBar");
  const detectedLinksList = document.getElementById("detectedLinksList");
  const copyAllLinksBtn = document.getElementById("copyAllLinksBtn");
  const attachmentsSection = document.getElementById("attachmentsSection");
  const attachmentsHeading = document.getElementById("attachmentsHeading");
  const mediaAttachmentsGrid = document.getElementById("mediaAttachmentsGrid");
  const fileAttachmentsList = document.getElementById("fileAttachmentsList");
  const dropOverlay = document.getElementById("dropOverlay");
  const pinNoteBtn = document.getElementById("pinNoteBtn");
  const deleteNoteBtn = document.getElementById("deleteNoteBtn");
  const editorBottomBar = document.getElementById("editorBottomBar");
  const wordCountLabel = document.getElementById("wordCountLabel");
  const editorChecklistBtn = document.getElementById("editorChecklistBtn");

  const imageLightbox = document.getElementById("imageLightbox");
  const lightboxTitle = document.getElementById("lightboxTitle");
  const lightboxDownloadBtn = document.getElementById("lightboxDownloadBtn");
  const lightboxCloseBtn = document.getElementById("lightboxCloseBtn");
  const lightboxImg = document.getElementById("lightboxImg");

  const deleteSheetBackdrop = document.getElementById("deleteSheetBackdrop");
  const deleteSheetTitle = document.getElementById("deleteSheetTitle");
  const confirmDeleteBtn = document.getElementById("confirmDeleteBtn");
  const cancelDeleteBtn = document.getElementById("cancelDeleteBtn");

  const undoToast = document.getElementById("undoToast");
  const toastMessage = document.getElementById("toastMessage");
  const undoDeleteBtn = document.getElementById("undoDeleteBtn");

  // --- Utilities ---

  function generateId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return `note_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function isDesktop() {
    return window.matchMedia("(min-width: 768px)").matches;
  }

  function startOfDay(ts) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function formatRowDate(ts) {
    const now = Date.now();
    const todayStart = startOfDay(now);
    const yesterdayStart = todayStart - 86400000;
    const weekStart = todayStart - 6 * 86400000;
    const d = new Date(ts);

    if (ts >= todayStart) {
      return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
    if (ts >= yesterdayStart) {
      return "Yesterday";
    }
    if (ts >= weekStart) {
      return d.toLocaleDateString([], { weekday: "long" });
    }
    return d.toLocaleDateString([], { month: "numeric", day: "numeric", year: "2-digit" });
  }

  function formatFullTimestamp(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString([], {
      month: "long",
      day: "numeric",
      year: "numeric",
    }) + " at " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function getSectionName(note) {
    if (note.pinned) return "Pinned";
    const todayStart = startOfDay(Date.now());
    const yesterdayStart = todayStart - 86400000;
    const sevenDaysStart = todayStart - 7 * 86400000;

    if (note.updatedAt >= todayStart) return "Today";
    if (note.updatedAt >= yesterdayStart) return "Yesterday";
    if (note.updatedAt >= sevenDaysStart) return "Previous 7 Days";
    return "Older";
  }

  function getWordCountText(title, body) {
    const combined = `${title} ${body}`.trim();
    if (!combined) return "0 words";
    const words = combined.split(/\s+/).filter(Boolean).length;
    return words === 1 ? "1 word" : `${words} words`;
  }

  function getNoteDisplayTitle(note) {
    const trimmed = note.title.trim();
    if (trimmed) return trimmed;
    const firstBodyLine = note.body
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    return firstBodyLine || "New Note";
  }

  function getNotePreview(note) {
    const trimmedTitle = note.title.trim();
    const lines = note.body
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    const textPreview = !trimmedTitle && lines.length > 0
      ? lines.slice(1).join(" ")
      : lines.join(" ");

    if (textPreview) return textPreview;
    if (Array.isArray(note.attachments) && note.attachments.length > 0) {
      const count = note.attachments.length;
      return count === 1 ? "1 attachment" : `${count} attachments`;
    }
    return "No additional text";
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function getFileExtension(name) {
    const idx = name.lastIndexOf(".");
    return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
  }

  function classifyFile(file) {
    const ext = getFileExtension(file.name);
    const type = (file.type || "").toLowerCase();

    const imageExts = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "heic", "heif", "avif", "tif", "tiff", "jfif"]);
    const videoExts = new Set(["mp4", "webm", "mov", "m4v", "avi", "mkv", "ogv", "3gp", "3g2", "wmv", "asf", "flv", "mpeg", "mpg", "ts", "m2ts"]);
    const audioExts = new Set(["mp3", "wav", "m4a", "ogg", "flac", "aac", "wma", "opus", "amr", "mid", "midi"]);
    const pdfExts = new Set(["pdf"]);
    const textExts = new Set(["txt", "md", "json", "xml", "log", "yml", "yaml"]);
    const archiveExts = new Set(["zip", "rar", "7z", "tar", "gz"]);
    const wordExts = new Set(["doc", "docx", "docm", "dotx", "dotm", "dot", "docb", "rtf"]);
    const excelExts = new Set(["xls", "xlsx", "xlsm", "xlsb", "xltx", "xltm", "xlt", "xla", "xlam", "xlk", "csv"]);
    const pptExts = new Set(["ppt", "pptx", "pptm", "ppsx", "ppsm", "pps", "potx", "potm", "pot", "ppa", "ppam"]);
    const onenoteExts = new Set(["one", "onetoc2"]);
    const publisherExts = new Set(["pub"]);
    const visioExts = new Set(["vsd", "vsdx", "vsdm", "vssx", "vss", "vssm", "vst", "vstx", "vstm"]);
    const accessExts = new Set(["accdb", "mdb", "accde", "accdr", "accdt"]);
    const projectExts = new Set(["mpp"]);
    const outlookExts = new Set(["msg", "oft"]);
    const otherMsExts = new Set(["xps", "oxps", "thmx", "odt", "ods", "odp"]);

    if ((type.startsWith("image/") && !type.includes("svg")) || imageExts.has(ext)) {
      return { category: "image", kind: "image", badge: "IMG", label: "Image" };
    }
    if (type.startsWith("video/") || videoExts.has(ext)) {
      return { category: "video", kind: "video", badge: "VID", label: "Video" };
    }
    if (wordExts.has(ext) || type.includes("wordprocessingml") || type === "application/msword") {
      return { category: "file", kind: "word", badge: "W", label: "Microsoft Word" };
    }
    if (excelExts.has(ext) || type.includes("spreadsheetml") || type.includes("ms-excel")) {
      return { category: "file", kind: "excel", badge: "X", label: "Microsoft Excel" };
    }
    if (pptExts.has(ext) || type.includes("presentationml") || type.includes("ms-powerpoint")) {
      return { category: "file", kind: "ppt", badge: "P", label: "Microsoft PowerPoint" };
    }
    if (onenoteExts.has(ext) || type.includes("onenote")) {
      return { category: "file", kind: "onenote", badge: "N", label: "Microsoft OneNote" };
    }
    if (publisherExts.has(ext) || type.includes("mspublisher")) {
      return { category: "file", kind: "publisher", badge: "PUB", label: "Microsoft Publisher" };
    }
    if (visioExts.has(ext) || type.includes("visio")) {
      return { category: "file", kind: "visio", badge: "VSD", label: "Microsoft Visio" };
    }
    if (accessExts.has(ext) || type.includes("msaccess")) {
      return { category: "file", kind: "access", badge: "ACC", label: "Microsoft Access" };
    }
    if (projectExts.has(ext) || type.includes("ms-project")) {
      return { category: "file", kind: "project", badge: "MPP", label: "Microsoft Project" };
    }
    if (outlookExts.has(ext) || type.includes("ms-outlook")) {
      return { category: "file", kind: "outlook", badge: "MSG", label: "Microsoft Outlook" };
    }
    if (pdfExts.has(ext) || type === "application/pdf") {
      return { category: "file", kind: "pdf", badge: "PDF", label: "PDF Document" };
    }
    if (audioExts.has(ext) || type.startsWith("audio/")) {
      return { category: "file", kind: "audio", badge: "AUD", label: "Audio File" };
    }
    if (textExts.has(ext) || (type.startsWith("text/") && !type.includes("html"))) {
      return { category: "file", kind: "text", badge: ext ? ext.toUpperCase().slice(0, 3) : "TXT", label: "Text File" };
    }
    if (archiveExts.has(ext) || type.includes("zip") || type.includes("compressed")) {
      return { category: "file", kind: "archive", badge: ext ? ext.toUpperCase().slice(0, 3) : "ZIP", label: "Archive" };
    }
    if (otherMsExts.has(ext)) {
      const msLabel = ["odt", "ods", "odp"].includes(ext) ? "OpenDocument" : "Microsoft File";
      return { category: "file", kind: "ms", badge: ext.toUpperCase().slice(0, 3), label: msLabel };
    }
    return null;
  }

  function extractLinks(text) {
    if (!text) return [];
    const regex = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
    const matches = text.match(regex) || [];
    const seen = new Set();
    const links = [];

    for (let raw of matches) {
      raw = raw.replace(/[.,;:!?)\]}>'"]+$/g, "");
      if (!raw) continue;
      const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      try {
        const parsed = new URL(href);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      } catch {
        continue;
      }
      if (!seen.has(href)) {
        seen.add(href);
        links.push({ label: raw, href });
      }
    }
    return links;
  }

  async function copyTextToClipboard(text) {
    if (!text) return false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to execCommand fallback
      }
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  function getTrashRemainingDays(deletedAt) {
    if (!deletedAt) return TRASH_RETENTION_DAYS;
    const remainingMs = Math.max(0, deletedAt + TRASH_RETENTION_MS - Date.now());
    return Math.max(1, Math.ceil(remainingMs / 86400000));
  }

  // Safely append highlighted text without raw HTML injection
  function appendHighlightedText(parent, text, query) {
    if (!query) {
      parent.textContent = text;
      return;
    }
    const lowerText = text.toLowerCase();
    const lowerQuery = query.toLowerCase();
    let cursor = 0;

    while (cursor < text.length) {
      const matchIndex = lowerText.indexOf(lowerQuery, cursor);
      if (matchIndex === -1) {
        parent.appendChild(document.createTextNode(text.slice(cursor)));
        break;
      }
      if (matchIndex > cursor) {
        parent.appendChild(document.createTextNode(text.slice(cursor, matchIndex)));
      }
      const mark = document.createElement("mark");
      mark.className = "search-hit";
      mark.textContent = text.slice(matchIndex, matchIndex + query.length);
      parent.appendChild(mark);
      cursor = matchIndex + query.length;
    }
  }

  // --- Theme ---

  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    if (saved === "dark" || saved === "light") {
      document.documentElement.setAttribute("data-theme", saved);
      return;
    }
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.setAttribute("data-theme", prefersDark ? "dark" : "light");
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(STORAGE_KEYS.THEME, next);
  }

  // --- API & Auth Helpers ---

  async function apiRequest(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = { ...(options.headers || {}) };
    if (method !== "GET" && method !== "HEAD") {
      headers["X-Requested-With"] = "TukDak";
    }
    const res = await fetch(url, {
      ...options,
      method,
      headers,
      credentials: "same-origin",
    });
    if (res.status === 401 && currentUser) {
      handleSessionExpired();
    }
    return res;
  }

  function handleSessionExpired() {
    currentUser = null;
    notes = [];
    activeNoteId = null;
    openSlotModal("Your session expired. Select your slot or enter a name to continue.");
  }

  function updateUserBadge() {
    if (!currentUser) {
      currentUserBadge.hidden = true;
      return;
    }
    const isListed = currentUser.privacy === "listed";
    currentUserBadge.textContent = `${currentUser.username} • #${currentUser.slotNumber} (${isListed ? "Shared" : "Only Me"})`;
    currentUserBadge.hidden = false;
  }

  function updateStorageUI(storage) {
    if (storage) {
      currentStorage = storage;
    }
    const s = currentStorage || (currentUser && currentUser.storage);
    if (!currentUser || !s) {
      slotStorageCard.hidden = true;
      sidebarStorageBtn.hidden = true;
      return;
    }

    const used = Number(s.usedBytes) || 0;
    const quota = Number(s.quotaBytes) || 250 * 1024 * 1024;
    const pct = Math.min(100, Math.round((used / quota) * 100));
    const isListed = currentUser.privacy === "listed";
    const privacyLabel = isListed ? "Shared (All Users)" : "Only Me (Private)";

    // Modal storage card
    slotStorageCard.hidden = false;
    slotStorageOwner.textContent = `${currentUser.username} • Slot #${currentUser.slotNumber}`;
    slotStorageMeta.textContent = `${formatBytes(used)} of ${formatBytes(quota)} (${pct}%)`;
    slotStorageFill.style.width = `${pct}%`;
    slotStorageBreakdown.textContent =
      `${s.noteCount || 0} notes • ${s.fileCount || 0} files • ${s.deletedCount || 0} recently deleted`;

    privacyToggleBtn.textContent = privacyLabel;
    privacyToggleBtn.classList.toggle("listed", isListed);

    clearSlotLockBtn.hidden = !currentUser.hasPasscode;
    slotLockInput.placeholder = currentUser.hasPasscode
      ? "Passcode active (enter new to change)"
      : "Optional Only Me passcode";

    // Sidebar storage view
    sidebarStorageBtn.hidden = false;
    sidebarStorageLabel.textContent = `Slot #${currentUser.slotNumber}: ${formatBytes(used)} / ${formatBytes(quota)}`;
    sidebarStorageFill.style.width = `${pct}%`;
    sidebarPrivacyTag.textContent = isListed ? "Shared" : "Only Me";
    sidebarPrivacyTag.classList.toggle("listed", isListed);
  }

  async function openSlotModal(errorMessage = "") {
    setAuthError(errorMessage);
    authPasscodeField.hidden = true;
    authPasscode.value = "";
    closeAuthModalBtn.hidden = !currentUser;
    renameSlotBtn.hidden = !currentUser;
    updateStorageUI();
    authScreen.hidden = false;
    await refreshAuthStatus();
    authUsername.focus();
  }

  function closeSlotModal() {
    if (!currentUser) return;
    authScreen.hidden = true;
    authPasscodeField.hidden = true;
    authPasscode.value = "";
    setAuthError("");
  }

  function setAuthError(message) {
    if (!message) {
      authErrorMsg.hidden = true;
      authErrorMsg.textContent = "";
    } else {
      authErrorMsg.hidden = false;
      authErrorMsg.textContent = message;
    }
  }

  function renderSlotChips(users) {
    existingSlotsList.replaceChildren();
    if (!Array.isArray(users) || users.length === 0) {
      existingSlotsWrap.hidden = true;
      return;
    }

    existingSlotsWrap.hidden = false;
    for (const u of users) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "slot-chip";
      if (currentUser && currentUser.id === u.id) {
        chip.classList.add("current");
      }
      const privacyTag = u.privacy === "listed" ? "Shared" : "Only Me";
      const usedText = u.storage ? formatBytes(u.storage.usedBytes) : "0 B";
      chip.title = `Open ${u.username} (${privacyTag} • ${usedText})`;

      const num = document.createElement("span");
      num.className = "slot-chip-num";
      num.textContent = `#${u.slotNumber}`;

      const name = document.createElement("span");
      name.textContent = u.username;

      const meta = document.createElement("span");
      meta.className = "slot-chip-meta";
      meta.textContent = `• ${usedText} • ${privacyTag}${u.hasPasscode ? " 🔒" : ""}`;

      chip.append(num, name, meta);
      chip.addEventListener("click", () => {
        if (u.hasPasscode && (!currentUser || currentUser.id !== u.id)) {
          authUsername.value = u.username;
          authPasscodeField.hidden = false;
          authPasscode.focus();
          setAuthError(`Enter passcode to unlock "${u.username}".`);
          return;
        }
        submitAuthEnter({ userId: u.id });
      });
      existingSlotsList.appendChild(chip);
    }
  }

  function updateSlotBanner(status) {
    const count = Number(status.registeredCount) || 0;
    authSlotPill.classList.remove("full");
    authSlotPill.textContent =
      `${count} Active ${count === 1 ? "User" : "Users"} • Unlimited Slots`;

    authModeHint.textContent =
      "Unlimited user slots. Enter any name to open your workspace or create a new private slot.";

    if (status.user && currentUser && status.user.id === currentUser.id) {
      currentUser = status.user;
      updateUserBadge();
      updateStorageUI(status.user.storage);
    }

    renderSlotChips(status.users);
  }

  async function submitAuthEnter(payload) {
    setAuthError("");
    authSubmitBtn.disabled = true;
    try {
      const res = await apiRequest("/api/auth/enter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresPasscode) {
          authPasscodeField.hidden = false;
          authPasscode.focus();
        }
        setAuthError(data.error || "Unable to open user slot.");
        await refreshAuthStatus();
        return;
      }
      authUsername.value = "";
      authPasscode.value = "";
      authPasscodeField.hidden = true;
      await enterWorkspace(data.user);
    } catch {
      setAuthError("Network error while contacting server.");
    } finally {
      authSubmitBtn.disabled = false;
    }
  }

  async function refreshAuthStatus() {
    if (window.location.protocol === "file:") {
      authSlotPill.classList.add("full");
      authSlotPill.textContent = "Server Required";
      authForm.querySelectorAll("input, button").forEach((el) => {
        el.disabled = true;
      });
      setAuthError("Start the secure server ('node server.js') and open http://localhost:3000.");
      return null;
    }

    try {
      const res = await apiRequest("/api/auth/status");
      if (!res.ok) throw new Error("Failed to check server status");
      const status = await res.json();
      updateSlotBanner(status);
      return status;
    } catch {
      setAuthError("Unable to reach Tuk Dak server. Make sure 'node server.js' is running.");
      return null;
    }
  }

  async function enterWorkspace(user) {
    flushPendingUndoCleanup();
    currentUser = user;
    currentFolder = "active";
    updateUserBadge();
    updateStorageUI(user.storage);
    authScreen.hidden = true;
    appShell.hidden = false;
    await loadNotes();

    const sorted = getSortedFilteredNotes();
    activeNoteId = isDesktop() && sorted.length > 0 ? sorted[0].id : null;
    setMobileView("list");
    renderNotesList();
    renderEditor();
  }

  async function renameCurrentSlot() {
    const username = authUsername.value.trim();
    if (!username) {
      setAuthError("Enter a new name first to rename your current slot.");
      return;
    }
    setAuthError("");
    renameSlotBtn.disabled = true;
    try {
      const res = await apiRequest("/api/auth/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "Unable to rename slot.");
        return;
      }
      currentUser = data.user;
      updateUserBadge();
      updateStorageUI(data.user.storage);
      authUsername.value = "";
      await refreshAuthStatus();
      showInfoToast(`Renamed slot to "${data.user.username}"`);
    } catch {
      setAuthError("Network error while renaming slot.");
    } finally {
      renameSlotBtn.disabled = false;
    }
  }

  async function toggleSlotPrivacy() {
    if (!currentUser) return;
    const nextPrivacy = currentUser.privacy === "listed" ? "private" : "listed";
    privacyToggleBtn.disabled = true;
    try {
      const res = await apiRequest("/api/auth/privacy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacy: nextPrivacy }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "Unable to update privacy.");
        return;
      }
      currentUser = data.user;
      updateUserBadge();
      updateStorageUI(data.user.storage);
      await refreshAuthStatus();
      showInfoToast(
        nextPrivacy === "listed"
          ? "Slot is now Shared (visible to all users)"
          : "Slot is now Only Me (Private)"
      );
    } catch {
      setAuthError("Network error while updating privacy.");
    } finally {
      privacyToggleBtn.disabled = false;
    }
  }

  async function updateSlotPasscode(passcode) {
    if (!currentUser) return;
    saveSlotLockBtn.disabled = true;
    clearSlotLockBtn.disabled = true;
    try {
      const res = await apiRequest("/api/auth/passcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "Unable to update slot passcode.");
        return;
      }
      currentUser = data.user;
      slotLockInput.value = "";
      updateStorageUI(data.user.storage);
      await refreshAuthStatus();
      showInfoToast(passcode ? "Only Me passcode lock enabled" : "Only Me passcode lock removed");
    } catch {
      setAuthError("Network error while updating passcode.");
    } finally {
      saveSlotLockBtn.disabled = false;
      clearSlotLockBtn.disabled = false;
    }
  }

  // --- Server Persistence ---

  async function loadNotes() {
    try {
      const res = await apiRequest("/api/notes");
      if (!res.ok) throw new Error("Failed to load notes");
      const data = await res.json();
      notes = Array.isArray(data.notes) ? data.notes : [];
      if (data.storage) updateStorageUI(data.storage);
      setSaveStatus("Saved", false);
    } catch {
      notes = [];
      setSaveStatus("Offline", false);
    }
  }

  async function persistNotesNow(keepalive = false) {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!currentUser) return;
    try {
      const res = await apiRequest("/api/notes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
        keepalive,
      });
      if (!res.ok) throw new Error("Save failed");
      if (!keepalive) {
        const data = await res.json().catch(() => null);
        if (data && data.storage) updateStorageUI(data.storage);
      }
      setSaveStatus("Saved", false);
    } catch {
      setSaveStatus("Save failed", false);
    }
  }

  function scheduleAutosave() {
    setSaveStatus("Saving...", true);
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persistNotesNow();
    }, AUTOSAVE_DELAY_MS);
  }

  function setSaveStatus(label, isSaving) {
    saveStatusEl.textContent = label;
    saveStatusEl.classList.toggle("saving", isSaving);
  }

  // --- Server File Storage ---

  function getFileDownloadUrl(id) {
    return `/api/files/${encodeURIComponent(id)}`;
  }

  function getFileInlineUrl(id) {
    return `/api/files/${encodeURIComponent(id)}?inline=1`;
  }

  function uploadFileWithProgress(file, onProgress) {
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/files", true);
      xhr.withCredentials = true;
      xhr.setRequestHeader("X-Requested-With", "TukDak");
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name || `attachment-${Date.now()}`));
      xhr.setRequestHeader("X-File-Mime", file.type || "application/octet-stream");

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0 && typeof onProgress === "function") {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };

      xhr.onload = () => {
        if (xhr.status === 401 && currentUser) {
          handleSessionExpired();
        }
        let data = {};
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
        } catch {
          data = {};
        }
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          data,
        });
      };

      xhr.onerror = () => {
        resolve({ ok: false, status: 0, data: { error: "Network error during upload" } });
      };

      xhr.send(file);
    });
  }

  async function deleteFileRecords(ids) {
    if (!ids || ids.length === 0 || !currentUser) return;
    const results = await Promise.all(
      ids.map((id) =>
        apiRequest(`/api/files/${encodeURIComponent(id)}`, { method: "DELETE" })
          .then((r) => (r.ok ? r.json().catch(() => null) : null))
          .catch(() => null)
      )
    );
    const lastWithStorage = [...results].reverse().find((r) => r && r.storage);
    if (lastWithStorage) {
      updateStorageUI(lastWithStorage.storage);
    }
  }

  // --- Data Queries & Sorting ---

  function getSortedFilteredNotes(folder = currentFolder) {
    const inFolder = notes.filter((n) =>
      folder === "trash" ? Boolean(n.deletedAt) : !n.deletedAt
    );
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? inFolder.filter((n) => {
          if (n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q)) {
            return true;
          }
          if (Array.isArray(n.attachments)) {
            return n.attachments.some((att) => att.name.toLowerCase().includes(q));
          }
          return false;
        })
      : [...inFolder];

    filtered.sort((a, b) => {
      if (folder === "trash") {
        return (b.deletedAt || 0) - (a.deletedAt || 0);
      }
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });

    return filtered;
  }

  function getActiveNote() {
    return notes.find((n) => n.id === activeNoteId) || null;
  }

  // --- Rendering ---

  function createPinSvg() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute(
      "d",
      "M16 3a1 1 0 0 1 .7 1.7L15 6.4v4.2l1.8 1.8a1 1 0 0 1 .3.7V14a1 1 0 0 1-1 1h-3v6a1 1 0 0 1-2 0v-6H8a1 1 0 0 1-1-1v-.9a1 1 0 0 1 .3-.7L9 10.6V6.4L7.3 4.7A1 1 0 0 1 8 3h8z"
    );
    svg.appendChild(path);
    return svg;
  }

  function createTrashSvg() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const p1 = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    p1.setAttribute("points", "3 6 5 6 21 6");
    const p2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p2.setAttribute(
      "d",
      "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
    );
    svg.append(p1, p2);
    return svg;
  }

  function createPaperclipSvg() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute(
      "d",
      "m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"
    );
    svg.appendChild(path);
    return svg;
  }

  function createDownloadSvg() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    const p1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p1.setAttribute("d", "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4");
    const p2 = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    p2.setAttribute("points", "7 10 12 15 17 10");
    const l1 = document.createElementNS("http://www.w3.org/2000/svg", "line");
    l1.setAttribute("x1", "12");
    l1.setAttribute("y1", "15");
    l1.setAttribute("x2", "12");
    l1.setAttribute("y2", "3");
    svg.append(p1, p2, l1);
    return svg;
  }

  function renderNotesList() {
    const activeAll = notes.filter((n) => !n.deletedAt);
    const trashAll = notes.filter((n) => Boolean(n.deletedAt));
    const filtered = getSortedFilteredNotes(currentFolder);
    const totalCount = currentFolder === "trash" ? trashAll.length : activeAll.length;
    const trimmedQuery = searchQuery.trim();

    activeFolderCount.textContent = String(activeAll.length);
    trashFolderCount.textContent = String(trashAll.length);
    activeFolderBtn.classList.toggle("active", currentFolder === "active");
    activeFolderBtn.setAttribute("aria-selected", currentFolder === "active" ? "true" : "false");
    trashFolderBtn.classList.toggle("active", currentFolder === "trash");
    trashFolderBtn.setAttribute("aria-selected", currentFolder === "trash" ? "true" : "false");
    trashBanner.hidden = currentFolder !== "trash" || trashAll.length === 0;
    newNoteBtn.hidden = currentFolder === "trash";

    noteCountEl.textContent =
      currentFolder === "trash"
        ? totalCount === 1 ? "1 Deleted" : `${totalCount} Deleted`
        : totalCount === 1 ? "1 Note" : `${totalCount} Notes`;

    clearSearchBtn.hidden = searchQuery.length === 0;
    notesListContainer.replaceChildren();

    if (filtered.length === 0) {
      emptyListState.hidden = false;
      if (trimmedQuery) {
        emptyListTitle.textContent = "No Results";
        emptyListSubtitle.textContent = `No notes matched "${trimmedQuery}".`;
      } else if (currentFolder === "trash") {
        emptyListTitle.textContent = "No Recently Deleted";
        emptyListSubtitle.textContent = "Deleted notes stay here for 30 days before permanent removal.";
      } else {
        emptyListTitle.textContent = "No Notes";
        emptyListSubtitle.textContent =
          "Tap the compose button below to start a new note.";
      }
      return;
    }

    emptyListState.hidden = true;

    const sectionOrder =
      currentFolder === "trash"
        ? ["Recently Deleted"]
        : ["Pinned", "Today", "Yesterday", "Previous 7 Days", "Older"];
    const grouped = new Map();
    for (const name of sectionOrder) grouped.set(name, []);
    for (const note of filtered) {
      const sec = currentFolder === "trash" ? "Recently Deleted" : getSectionName(note);
      grouped.get(sec).push(note);
    }

    for (const sectionName of sectionOrder) {
      const items = grouped.get(sectionName);
      if (!items || items.length === 0) continue;

      const sectionEl = document.createElement("section");
      sectionEl.className = "notes-section";

      const headingEl = document.createElement("h2");
      headingEl.className = "section-heading";
      if (sectionName === "Pinned") {
        headingEl.appendChild(createPinSvg());
      }
      headingEl.appendChild(document.createTextNode(sectionName));
      sectionEl.appendChild(headingEl);

      const groupCard = document.createElement("div");
      groupCard.className = "notes-group";

      for (const note of items) {
        const row = document.createElement("div");
        row.className = "note-row";
        if (note.id === activeNoteId) row.classList.add("active");
        row.dataset.noteId = note.id;

        const mainBtn = document.createElement("button");
        mainBtn.type = "button";
        mainBtn.className = "note-row-main";
        if (note.id === activeNoteId) {
          mainBtn.setAttribute("aria-current", "true");
        }
        mainBtn.addEventListener("click", () => openNote(note.id));

        const content = document.createElement("div");
        content.className = "note-row-content";

        const titleLine = document.createElement("div");
        titleLine.className = "note-row-title-line";

        if (note.pinned && !note.deletedAt) {
          const pinBadge = document.createElement("span");
          pinBadge.className = "note-pin-badge";
          pinBadge.appendChild(createPinSvg());
          titleLine.appendChild(pinBadge);
        }

        const titleSpan = document.createElement("span");
        titleSpan.className = "note-row-title";
        appendHighlightedText(titleSpan, getNoteDisplayTitle(note), trimmedQuery);
        titleLine.appendChild(titleSpan);

        if (Array.isArray(note.attachments) && note.attachments.length > 0) {
          const attachBadge = document.createElement("span");
          attachBadge.className = "note-attach-badge";
          attachBadge.appendChild(createPaperclipSvg());
          attachBadge.appendChild(
            document.createTextNode(String(note.attachments.length))
          );
          titleLine.appendChild(attachBadge);
        }

        const metaLine = document.createElement("div");
        metaLine.className = "note-row-meta";

        const dateSpan = document.createElement("span");
        dateSpan.className = "note-row-date";
        dateSpan.textContent = note.deletedAt
          ? `${getTrashRemainingDays(note.deletedAt)}d left`
          : formatRowDate(note.updatedAt);

        const previewSpan = document.createElement("span");
        previewSpan.className = "note-row-preview";
        appendHighlightedText(previewSpan, getNotePreview(note), trimmedQuery);

        metaLine.append(dateSpan, previewSpan);
        content.append(titleLine, metaLine);
        mainBtn.appendChild(content);

        const rowActions = document.createElement("div");
        rowActions.className = "note-row-actions";

        if (note.deletedAt) {
          const rowRecoverBtn = document.createElement("button");
          rowRecoverBtn.type = "button";
          rowRecoverBtn.className = "note-row-recover";
          rowRecoverBtn.textContent = "Recover";
          rowRecoverBtn.title = `Recover ${getNoteDisplayTitle(note)}`;
          rowRecoverBtn.addEventListener("click", () => recoverNote(note.id, false));
          rowActions.appendChild(rowRecoverBtn);
        }

        const rowDeleteBtn = document.createElement("button");
        rowDeleteBtn.type = "button";
        rowDeleteBtn.className = "note-row-delete";
        rowDeleteBtn.setAttribute(
          "aria-label",
          note.deletedAt
            ? `Permanently delete ${getNoteDisplayTitle(note)}`
            : `Delete ${getNoteDisplayTitle(note)}`
        );
        rowDeleteBtn.title = note.deletedAt ? "Delete permanently" : "Move to Recently Deleted";
        rowDeleteBtn.appendChild(createTrashSvg());
        rowDeleteBtn.addEventListener("click", () => {
          requestDeleteNote(note.id);
        });
        rowActions.appendChild(rowDeleteBtn);

        row.append(mainBtn, rowActions);
        groupCard.appendChild(row);
      }

      sectionEl.appendChild(groupCard);
      notesListContainer.appendChild(sectionEl);
    }
  }

  function autoResizeBody() {
    noteBodyInput.style.height = "auto";
    noteBodyInput.style.height = `${Math.max(180, noteBodyInput.scrollHeight)}px`;
  }

  function renderDetectedLinks(note) {
    detectedLinksList.replaceChildren();
    if (!note) {
      detectedLinksBar.hidden = true;
      copyAllLinksBtn.hidden = true;
      return;
    }
    const links = extractLinks(`${note.title}\n${note.body}`);
    if (links.length === 0) {
      detectedLinksBar.hidden = true;
      copyAllLinksBtn.hidden = true;
      return;
    }

    detectedLinksBar.hidden = false;
    copyAllLinksBtn.hidden = links.length < 2;

    for (const item of links) {
      const row = document.createElement("div");
      row.className = "link-row";

      const anchor = document.createElement("a");
      anchor.className = "link-anchor";
      anchor.href = item.href;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = item.label;
      anchor.title = item.href;

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "link-copy-btn";
      copyBtn.textContent = "Copy Link";
      copyBtn.addEventListener("click", async () => {
        const ok = await copyTextToClipboard(item.href);
        showInfoToast(ok ? "Copied link to clipboard" : "Unable to copy link");
      });

      row.append(anchor, copyBtn);
      detectedLinksList.appendChild(row);
    }
  }

  function renderEditor() {
    const note = getActiveNote();

    if (!note) {
      editorSurface.hidden = true;
      editorEmptyState.hidden = false;
      editorNavActions.hidden = true;
      detectedLinksBar.hidden = true;
      attachmentsSection.hidden = true;
      wordCountLabel.textContent = "0 words";
      return;
    }

    const isDeleted = Boolean(note.deletedAt);
    editorSurface.hidden = false;
    editorEmptyState.hidden = true;
    editorNavActions.hidden = false;

    noteTimestampEl.textContent = isDeleted
      ? `Deleted ${formatFullTimestamp(note.deletedAt)} • ${getTrashRemainingDays(note.deletedAt)}d left`
      : formatFullTimestamp(note.updatedAt);

    if (noteTitleInput.value !== note.title) {
      noteTitleInput.value = note.title;
    }
    if (noteBodyInput.value !== note.body) {
      noteBodyInput.value = note.body;
    }
    noteTitleInput.readOnly = isDeleted;
    noteBodyInput.readOnly = isDeleted;
    autoResizeBody();

    recoverNoteBtn.hidden = !isDeleted;
    attachFileBtn.hidden = isDeleted;
    inlineAttachBtn.hidden = isDeleted;
    quickAttachBar.hidden = isDeleted;
    pinNoteBtn.hidden = isDeleted;
    editorChecklistBtn.hidden = isDeleted;

    deleteNoteBtn.title = isDeleted ? "Delete permanently" : "Move to Recently Deleted";
    deleteNoteBtn.setAttribute(
      "aria-label",
      isDeleted ? "Delete permanently" : "Move to Recently Deleted"
    );

    pinNoteBtn.classList.toggle("pin-active", Boolean(note.pinned));
    pinNoteBtn.setAttribute("aria-label", note.pinned ? "Unpin note" : "Pin note");
    pinNoteBtn.title = note.pinned ? "Unpin note" : "Pin note";
    wordCountLabel.textContent = getWordCountText(note.title, note.body);
    renderDetectedLinks(note);
    renderAttachments(note);
  }

  function renderAttachments(note) {
    mediaAttachmentsGrid.replaceChildren();
    fileAttachmentsList.replaceChildren();

    const attachments = Array.isArray(note.attachments) ? note.attachments : [];
    if (attachments.length === 0) {
      attachmentsSection.hidden = true;
      mediaAttachmentsGrid.hidden = true;
      fileAttachmentsList.hidden = true;
      return;
    }

    attachmentsSection.hidden = false;
    attachmentsHeading.textContent =
      attachments.length === 1
        ? "1 Attachment"
        : `${attachments.length} Attachments`;

    let mediaCount = 0;
    let fileCount = 0;

    for (const att of attachments) {
      const inlineUrl = getFileInlineUrl(att.id);
      const downloadUrl = getFileDownloadUrl(att.id);

      if (att.category === "image" || att.category === "video") {
        mediaCount += 1;
        const card = document.createElement("div");
        card.className = "media-card";

        const previewWrap = document.createElement("div");
        previewWrap.className = "media-preview-wrap";

        if (att.category === "image") {
          const img = document.createElement("img");
          img.src = inlineUrl;
          img.alt = att.name;
          img.loading = "lazy";
          img.addEventListener("click", () =>
            openImageLightbox(att.name, inlineUrl, downloadUrl)
          );
          previewWrap.appendChild(img);
        } else {
          const video = document.createElement("video");
          video.src = inlineUrl;
          video.controls = true;
          video.playsInline = true;
          video.preload = "metadata";
          previewWrap.appendChild(video);
        }

        const footer = document.createElement("div");
        footer.className = "media-card-footer";

        const info = document.createElement("div");
        info.className = "media-card-info";

        const nameEl = document.createElement("span");
        nameEl.className = "media-card-name";
        nameEl.textContent = att.name;
        nameEl.title = att.name;

        const sizeEl = document.createElement("span");
        sizeEl.className = "media-card-size";
        sizeEl.textContent = `${att.label} • ${formatBytes(att.size)}`;

        info.append(nameEl, sizeEl);

        const actions = buildAttachmentActions(att, downloadUrl, Boolean(note.deletedAt));
        footer.append(info, actions);
        card.append(previewWrap, footer);
        mediaAttachmentsGrid.appendChild(card);
      } else {
        fileCount += 1;
        const card = document.createElement("div");
        card.className = "file-card";
        card.title = `Download ${att.name}`;

        const badge = document.createElement("div");
        badge.className = `file-type-badge ${att.kind || ""}`;
        badge.textContent = att.badge || "FILE";

        const info = document.createElement("div");
        info.className = "file-card-info";

        const nameEl = document.createElement("span");
        nameEl.className = "file-card-name";
        nameEl.textContent = att.name;
        nameEl.title = att.name;

        const metaEl = document.createElement("span");
        metaEl.className = "file-card-meta";
        metaEl.textContent = `${att.label} • ${formatBytes(att.size)}`;

        info.append(nameEl, metaEl);
        const actions = buildAttachmentActions(att, downloadUrl, Boolean(note.deletedAt));

        card.addEventListener("click", (e) => {
          if (e.target.closest(".attachment-actions")) return;
          const a = document.createElement("a");
          a.href = downloadUrl;
          a.download = att.name;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        });

        card.append(badge, info, actions);
        fileAttachmentsList.appendChild(card);
      }
    }

    mediaAttachmentsGrid.hidden = mediaCount === 0;
    fileAttachmentsList.hidden = fileCount === 0;
  }

  function buildAttachmentActions(att, downloadUrl, isReadOnly = false) {
    const actions = document.createElement("div");
    actions.className = "attachment-actions";

    if (downloadUrl) {
      const downloadLink = document.createElement("a");
      downloadLink.className = "att-btn";
      downloadLink.href = downloadUrl;
      downloadLink.download = att.name;
      downloadLink.title = `Download ${att.name}`;
      downloadLink.setAttribute("aria-label", `Download ${att.name}`);
      downloadLink.appendChild(createDownloadSvg());
      actions.appendChild(downloadLink);
    }

    if (!isReadOnly) {
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "att-btn delete";
      removeBtn.title = `Remove ${att.name}`;
      removeBtn.setAttribute("aria-label", `Remove ${att.name}`);
      removeBtn.appendChild(createTrashSvg());
      removeBtn.addEventListener("click", () => removeAttachment(att.id));
      actions.appendChild(removeBtn);
    }

    return actions;
  }

  function openImageLightbox(name, viewUrl, downloadUrl = viewUrl) {
    lightboxTitle.textContent = name;
    lightboxImg.src = viewUrl;
    lightboxImg.alt = name;
    lightboxDownloadBtn.href = downloadUrl;
    lightboxDownloadBtn.download = name;
    imageLightbox.hidden = false;
    lightboxCloseBtn.focus();
  }

  function closeImageLightbox() {
    imageLightbox.hidden = true;
    lightboxImg.removeAttribute("src");
  }

  function setUploadProgress(visible, label = "", pct = 0) {
    uploadProgressWrap.hidden = !visible;
    if (visible) {
      uploadProgressLabel.textContent = label;
      uploadProgressPct.textContent = `${pct}%`;
      uploadProgressFill.style.width = `${pct}%`;
    } else {
      uploadProgressFill.style.width = "0%";
    }
  }

  async function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    let note = getActiveNote();
    if (note && note.deletedAt) {
      showInfoToast("Recover this note first to add files.");
      return;
    }
    if (!note) {
      createNewNote();
      note = getActiveNote();
      if (!note) return;
    }

    if (!Array.isArray(note.attachments)) {
      note.attachments = [];
    }

    let addedCount = 0;
    let skippedCount = 0;
    let lastError = "";
    let latestStorage = null;
    setSaveStatus("Uploading...", true);

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const meta = classifyFile(file);
      if (!meta) {
        skippedCount += 1;
        lastError = `Unsupported file type: "${file.name}"`;
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        skippedCount += 1;
        lastError = `"${file.name}" exceeds the 100 MB file limit.`;
        continue;
      }

      const prefix = files.length > 1 ? `(${i + 1}/${files.length}) ` : "";
      setUploadProgress(true, `${prefix}Uploading ${file.name}...`, 0);

      const result = await uploadFileWithProgress(file, (pct) => {
        setUploadProgress(true, `${prefix}Uploading ${file.name}...`, pct);
      });

      if (!result.ok || !result.data.attachment) {
        lastError = result.data.error || "Upload failed";
        skippedCount += 1;
        continue;
      }

      note.attachments.push(result.data.attachment);
      if (result.data.storage) latestStorage = result.data.storage;
      addedCount += 1;
    }

    setUploadProgress(false);

    if (latestStorage) {
      updateStorageUI(latestStorage);
    }

    if (addedCount > 0) {
      note.updatedAt = Date.now();
      await persistNotesNow();
      renderNotesList();
      renderEditor();
      showInfoToast(
        addedCount === 1
          ? `Added "${note.attachments[note.attachments.length - 1].name}"`
          : `Added ${addedCount} files`
      );
    } else {
      setSaveStatus("Saved", false);
    }

    if (skippedCount > 0) {
      showInfoToast(
        lastError ||
          `Skipped ${skippedCount} unsupported file${skippedCount > 1 ? "s" : ""}`
      );
    }
  }

  function flushPendingUndoCleanup() {
    if (!pendingUndoAction) return;
    if (pendingUndoAction.type === "remove-attachment" && pendingUndoAction.attachment) {
      deleteFileRecords([pendingUndoAction.attachment.id]);
    }
    pendingUndoAction = null;
  }

  async function removeAttachment(attachmentId) {
    const note = getActiveNote();
    if (!note || note.deletedAt || !Array.isArray(note.attachments)) return;

    const index = note.attachments.findIndex((att) => att.id === attachmentId);
    if (index === -1) return;

    flushPendingUndoCleanup();
    const [removedAtt] = note.attachments.splice(index, 1);
    note.updatedAt = Date.now();
    await persistNotesNow();
    renderNotesList();
    renderEditor();

    pendingUndoAction = {
      type: "remove-attachment",
      noteId: note.id,
      attachment: removedAtt,
      index,
    };
    showUndoToast(`Removed "${removedAtt.name}"`);
  }

  function setMobileView(view) {
    appShell.setAttribute("data-view", view);
  }

  // --- Note Actions ---

  function openNote(id, focusTarget = null) {
    if (saveTimer) persistNotesNow();
    activeNoteId = id;
    renderNotesList();
    renderEditor();
    setMobileView("editor");

    if (focusTarget === "title") {
      setTimeout(() => noteTitleInput.focus(), 60);
    } else if (focusTarget === "body") {
      setTimeout(() => noteBodyInput.focus(), 60);
    }
  }

  function switchFolder(folder) {
    if (saveTimer) persistNotesNow();
    currentFolder = folder === "trash" ? "trash" : "active";
    const list = getSortedFilteredNotes(currentFolder);
    const active = getActiveNote();
    const activeMatchesFolder =
      active && (currentFolder === "trash" ? Boolean(active.deletedAt) : !active.deletedAt);

    if (!activeMatchesFolder) {
      activeNoteId = isDesktop() && list.length > 0 ? list[0].id : null;
    }
    renderNotesList();
    renderEditor();
  }

  function createNewNote() {
    if (saveTimer) persistNotesNow();

    if (currentFolder === "trash") {
      currentFolder = "active";
    }

    // Clear search if active so the newly created note is visible in the list
    if (searchQuery) {
      searchQuery = "";
      searchInput.value = "";
    }

    const now = Date.now();
    const newNote = {
      id: generateId(),
      title: "",
      body: "",
      pinned: false,
      attachments: [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    notes.unshift(newNote);
    persistNotesNow();
    openNote(newNote.id, "title");
  }

  function updateActiveNote(fields) {
    const note = getActiveNote();
    if (!note || note.deletedAt) return;

    Object.assign(note, fields, { updatedAt: Date.now() });
    noteTimestampEl.textContent = formatFullTimestamp(note.updatedAt);
    wordCountLabel.textContent = getWordCountText(note.title, note.body);
    renderDetectedLinks(note);
    renderNotesList();
    scheduleAutosave();
  }

  function togglePinActiveNote() {
    const note = getActiveNote();
    if (!note || note.deletedAt) return;
    note.pinned = !note.pinned;
    note.updatedAt = Date.now();
    persistNotesNow();
    renderNotesList();
    renderEditor();
  }

  function recoverNote(id, openAfter = true) {
    const note = notes.find((n) => n.id === id);
    if (!note || !note.deletedAt) return;

    note.deletedAt = null;
    note.updatedAt = Date.now();
    persistNotesNow();

    if (openAfter) {
      currentFolder = "active";
      openNote(note.id);
    } else {
      const remaining = getSortedFilteredNotes("trash");
      if (activeNoteId === id) {
        activeNoteId = isDesktop() && remaining.length > 0 ? remaining[0].id : null;
        if (!isDesktop() && !activeNoteId) setMobileView("list");
      }
      renderNotesList();
      renderEditor();
    }
    showInfoToast(`Recovered "${getNoteDisplayTitle(note)}"`);
  }

  function requestDeleteNote(id) {
    if (!id) return;
    const note = notes.find((n) => n.id === id);
    if (!note) return;

    if (note.deletedAt) {
      pendingConfirmAction = { type: "perm-delete", noteId: id };
      deleteSheetTitle.textContent =
        "This note and its attachments will be permanently deleted. This cannot be undone.";
      confirmDeleteBtn.textContent = "Delete Permanently";
    } else {
      pendingConfirmAction = { type: "soft-delete", noteId: id };
      deleteSheetTitle.textContent =
        "Move this note to Recently Deleted? You can recover it for 30 days.";
      confirmDeleteBtn.textContent = "Move to Recently Deleted";
    }
    deleteSheetBackdrop.hidden = false;
    confirmDeleteBtn.focus();
  }

  function requestEmptyTrash() {
    const trashCount = notes.filter((n) => Boolean(n.deletedAt)).length;
    if (trashCount === 0) return;
    pendingConfirmAction = { type: "empty-trash" };
    deleteSheetTitle.textContent =
      `Permanently delete all ${trashCount} ${trashCount === 1 ? "note" : "notes"} in Recently Deleted? This cannot be undone.`;
    confirmDeleteBtn.textContent = "Delete All Permanently";
    deleteSheetBackdrop.hidden = false;
    confirmDeleteBtn.focus();
  }

  function closeDeleteSheet() {
    pendingConfirmAction = null;
    deleteSheetBackdrop.hidden = true;
  }

  function purgeNoteFiles(note) {
    if (!note || !Array.isArray(note.attachments) || note.attachments.length === 0) {
      return;
    }
    deleteFileRecords(note.attachments.map((att) => att.id));
  }

  async function executeDeleteNote() {
    const action = pendingConfirmAction;
    closeDeleteSheet();
    if (!action) return;

    if (action.type === "empty-trash") {
      flushPendingUndoCleanup();
      try {
        const res = await apiRequest("/api/trash", { method: "DELETE" });
        if (!res.ok) throw new Error("Failed");
        const data = await res.json();
        notes = Array.isArray(data.notes) ? data.notes : notes.filter((n) => !n.deletedAt);
        if (data.storage) updateStorageUI(data.storage);
        activeNoteId = null;
        if (!isDesktop()) setMobileView("list");
        renderNotesList();
        renderEditor();
        showInfoToast("Emptied Recently Deleted");
      } catch {
        showInfoToast("Unable to empty Recently Deleted");
      }
      return;
    }

    const targetId = action.noteId;
    const index = notes.findIndex((n) => n.id === targetId);
    if (index === -1) return;

    if (action.type === "perm-delete") {
      flushPendingUndoCleanup();
      const [removed] = notes.splice(index, 1);
      purgeNoteFiles(removed);
      if (activeNoteId === targetId) {
        if (isDesktop()) {
          const nextList = getSortedFilteredNotes(currentFolder);
          activeNoteId = nextList.length > 0 ? nextList[0].id : null;
        } else {
          activeNoteId = null;
          setMobileView("list");
        }
      }
      await persistNotesNow();
      renderNotesList();
      renderEditor();
      showInfoToast(`Permanently deleted "${getNoteDisplayTitle(removed)}"`);
      return;
    }

    // Soft delete -> move to Recently Deleted with Undo
    flushPendingUndoCleanup();
    const target = notes[index];
    const wasPinned = Boolean(target.pinned);
    target.deletedAt = Date.now();
    target.pinned = false;
    target.updatedAt = Date.now();
    pendingUndoAction = {
      type: "soft-delete-note",
      noteId: target.id,
      wasPinned,
    };

    if (activeNoteId === targetId) {
      if (isDesktop()) {
        const nextList = getSortedFilteredNotes(currentFolder);
        activeNoteId = nextList.length > 0 ? nextList[0].id : null;
      } else {
        activeNoteId = null;
        setMobileView("list");
      }
    }

    await persistNotesNow();
    renderNotesList();
    renderEditor();
    showUndoToast(`Moved "${getNoteDisplayTitle(target)}" to Recently Deleted`);
  }

  function showUndoToast(message) {
    toastMessage.textContent = message;
    undoDeleteBtn.hidden = false;
    undoToast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      undoToast.hidden = true;
      flushPendingUndoCleanup();
    }, TOAST_DURATION_MS);
  }

  function showInfoToast(message) {
    toastMessage.textContent = message;
    undoDeleteBtn.hidden = true;
    undoToast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      undoToast.hidden = true;
      undoDeleteBtn.hidden = false;
    }, 3200);
  }

  async function undoLastDelete() {
    if (!pendingUndoAction) return;
    const action = pendingUndoAction;
    pendingUndoAction = null;
    undoToast.hidden = true;
    if (toastTimer) clearTimeout(toastTimer);

    if (action.type === "soft-delete-note") {
      const note = notes.find((n) => n.id === action.noteId);
      if (!note) return;
      note.deletedAt = null;
      note.pinned = Boolean(action.wasPinned);
      note.updatedAt = Date.now();
      currentFolder = "active";
      await persistNotesNow();
      openNote(note.id);
      return;
    }

    if (action.type === "remove-attachment") {
      const note = notes.find((n) => n.id === action.noteId);
      if (!note) return;
      if (!Array.isArray(note.attachments)) note.attachments = [];
      const idx = Math.min(action.index, note.attachments.length);
      note.attachments.splice(idx, 0, action.attachment);
      note.updatedAt = Date.now();
      await persistNotesNow();
      renderNotesList();
      renderEditor();
    }
  }

  async function copyActiveNoteText() {
    const note = getActiveNote();
    if (!note) return;
    const parts = [];
    if (note.title.trim()) parts.push(note.title.trim());
    if (note.body.trim()) parts.push(note.body.trim());
    let text = parts.join("\n\n");
    if (!text && Array.isArray(note.attachments) && note.attachments.length > 0) {
      text = note.attachments.map((a) => a.name).join("\n");
    }
    if (!text) {
      showInfoToast("Nothing to copy");
      return;
    }
    const ok = await copyTextToClipboard(text);
    showInfoToast(ok ? "Copied note text" : "Unable to copy text");
  }

  async function copyAllNoteLinks() {
    const note = getActiveNote();
    if (!note) return;
    const links = extractLinks(`${note.title}\n${note.body}`);
    if (links.length === 0) return;
    const ok = await copyTextToClipboard(links.map((l) => l.href).join("\n"));
    showInfoToast(ok ? `Copied ${links.length} links` : "Unable to copy links");
  }

  function downloadActiveNote() {
    const note = getActiveNote();
    if (!note) return;
    const title = getNoteDisplayTitle(note);
    const lines = [
      title,
      `Updated: ${formatFullTimestamp(note.updatedAt)}`,
      "",
      note.body || "",
    ];
    if (Array.isArray(note.attachments) && note.attachments.length > 0) {
      lines.push("", "Attachments:");
      for (const att of note.attachments) {
        lines.push(`- ${att.name} (${att.label}, ${formatBytes(att.size)})`);
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = title.replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "note";
    a.href = url;
    a.download = `${safeName}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showInfoToast(`Downloaded "${safeName}.txt"`);
  }

  function insertBulletAtCursor() {
    const note = getActiveNote();
    if (!note) return;

    const start = noteBodyInput.selectionStart ?? noteBodyInput.value.length;
    const end = noteBodyInput.selectionEnd ?? noteBodyInput.value.length;
    const value = noteBodyInput.value;
    const needsLeadingNewline = start > 0 && value[start - 1] !== "\n";
    const insertText = `${needsLeadingNewline ? "\n" : ""}• `;

    noteBodyInput.value = value.slice(0, start) + insertText + value.slice(end);
    const nextPos = start + insertText.length;
    noteBodyInput.focus();
    noteBodyInput.setSelectionRange(nextPos, nextPos);
    autoResizeBody();
    updateActiveNote({ body: noteBodyInput.value });
  }

  // --- Event Listeners ---

  themeToggleBtn.addEventListener("click", toggleTheme);
  newNoteBtn.addEventListener("click", createNewNote);
  editorNewNoteBtn.addEventListener("click", createNewNote);
  emptyNewNoteBtn.addEventListener("click", createNewNote);

  backToListBtn.addEventListener("click", () => {
    if (saveTimer) persistNotesNow();
    setMobileView("list");
  });

  doneEditBtn.addEventListener("click", () => {
    if (saveTimer) persistNotesNow();
    noteTitleInput.blur();
    noteBodyInput.blur();
    if (!isDesktop()) {
      setMobileView("list");
    }
  });

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value;
    renderNotesList();
  });

  clearSearchBtn.addEventListener("click", () => {
    searchQuery = "";
    searchInput.value = "";
    searchInput.focus();
    renderNotesList();
  });

  noteTitleInput.addEventListener("input", () => {
    updateActiveNote({ title: noteTitleInput.value });
  });

  noteTitleInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      noteBodyInput.focus();
    }
  });

  noteBodyInput.addEventListener("input", () => {
    autoResizeBody();
    updateActiveNote({ body: noteBodyInput.value });
  });

  activeFolderBtn.addEventListener("click", () => switchFolder("active"));
  trashFolderBtn.addEventListener("click", () => switchFolder("trash"));
  emptyTrashBtn.addEventListener("click", requestEmptyTrash);
  sidebarStorageBtn.addEventListener("click", () => openSlotModal());

  recoverNoteBtn.addEventListener("click", () => {
    if (activeNoteId) recoverNote(activeNoteId, true);
  });
  copyNoteBtn.addEventListener("click", copyActiveNoteText);
  copyAllLinksBtn.addEventListener("click", copyAllNoteLinks);
  downloadNoteBtn.addEventListener("click", downloadActiveNote);

  function openAttachmentPicker(acceptValue = DEFAULT_ACCEPT) {
    fileAttachmentInput.accept = acceptValue;
    fileAttachmentInput.click();
  }

  attachFileBtn.addEventListener("click", () => openAttachmentPicker(DEFAULT_ACCEPT));
  inlineAttachBtn.addEventListener("click", () => openAttachmentPicker(DEFAULT_ACCEPT));
  quickAttachImageBtn.addEventListener("click", () => openAttachmentPicker(IMAGE_ACCEPT));
  quickAttachVideoBtn.addEventListener("click", () => openAttachmentPicker(VIDEO_ACCEPT));
  quickAttachMsBtn.addEventListener("click", () => openAttachmentPicker(MS_ACCEPT));
  quickAttachAnyBtn.addEventListener("click", () => openAttachmentPicker(DEFAULT_ACCEPT));
  emptyAttachImageBtn.addEventListener("click", () => openAttachmentPicker(IMAGE_ACCEPT));
  emptyAttachVideoBtn.addEventListener("click", () => openAttachmentPicker(VIDEO_ACCEPT));
  emptyAttachMsBtn.addEventListener("click", () => openAttachmentPicker(MS_ACCEPT));

  fileAttachmentInput.addEventListener("change", () => {
    if (fileAttachmentInput.files && fileAttachmentInput.files.length > 0) {
      handleFilesSelected(fileAttachmentInput.files);
      fileAttachmentInput.value = "";
    }
    fileAttachmentInput.accept = DEFAULT_ACCEPT;
  });

  editorPane.addEventListener("dragenter", (e) => {
    const active = getActiveNote();
    if (active && active.deletedAt) return;
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
    e.preventDefault();
    dragDepth += 1;
    dropOverlay.hidden = false;
  });

  editorPane.addEventListener("dragover", (e) => {
    const active = getActiveNote();
    if (active && active.deletedAt) return;
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });

  editorPane.addEventListener("dragleave", () => {
    if (dragDepth > 0) dragDepth -= 1;
    if (dragDepth === 0) dropOverlay.hidden = true;
  });

  editorPane.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    const active = getActiveNote();
    if (active && active.deletedAt) return;
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelected(e.dataTransfer.files);
    }
  });

  editorSurface.addEventListener("paste", (e) => {
    const active = getActiveNote();
    if (active && active.deletedAt) return;
    const items = e.clipboardData && e.clipboardData.files;
    if (items && items.length > 0) {
      e.preventDefault();
      handleFilesSelected(items);
    }
  });

  lightboxCloseBtn.addEventListener("click", closeImageLightbox);
  imageLightbox.addEventListener("click", (e) => {
    if (e.target === imageLightbox || e.target.classList.contains("lightbox-stage")) {
      closeImageLightbox();
    }
  });

  pinNoteBtn.addEventListener("click", togglePinActiveNote);
  deleteNoteBtn.addEventListener("click", () => requestDeleteNote(activeNoteId));
  editorChecklistBtn.addEventListener("click", insertBulletAtCursor);

  confirmDeleteBtn.addEventListener("click", executeDeleteNote);
  cancelDeleteBtn.addEventListener("click", closeDeleteSheet);
  deleteSheetBackdrop.addEventListener("click", (e) => {
    if (e.target === deleteSheetBackdrop) closeDeleteSheet();
  });

  undoDeleteBtn.addEventListener("click", undoLastDelete);

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") {
      e.preventDefault();
      createNewNote();
    } else if (e.key === "Escape") {
      if (!authScreen.hidden && currentUser) {
        closeSlotModal();
      } else if (!imageLightbox.hidden) {
        closeImageLightbox();
      } else if (!deleteSheetBackdrop.hidden) {
        closeDeleteSheet();
      } else if (document.activeElement === searchInput && searchQuery) {
        searchQuery = "";
        searchInput.value = "";
        renderNotesList();
      }
    }
  });

  currentUserBadge.addEventListener("click", () => openSlotModal());
  closeAuthModalBtn.addEventListener("click", closeSlotModal);
  authScreen.addEventListener("click", (e) => {
    if (e.target === authScreen) closeSlotModal();
  });
  renameSlotBtn.addEventListener("click", renameCurrentSlot);
  privacyToggleBtn.addEventListener("click", toggleSlotPrivacy);
  saveSlotLockBtn.addEventListener("click", () => {
    const code = slotLockInput.value.trim();
    if (!code) {
      setAuthError("Enter a passcode first to lock your Only Me slot.");
      return;
    }
    updateSlotPasscode(code);
  });
  clearSlotLockBtn.addEventListener("click", () => updateSlotPasscode(""));
  newPrivateSlotBtn.addEventListener("click", async () => {
    if (saveTimer) await persistNotesNow();
    const desiredName = authUsername.value.trim();
    await submitAuthEnter({
      createNew: true,
      username: desiredName || undefined,
      privacy: "private",
    });
  });

  authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = authUsername.value.trim();
    if (!username) {
      setAuthError("Please enter a name or pick an existing user slot below.");
      return;
    }
    if (saveTimer) await persistNotesNow();
    const payload = { username };
    if (!authPasscodeField.hidden && authPasscode.value) {
      payload.passcode = authPasscode.value;
    }
    await submitAuthEnter(payload);
  });

  window.addEventListener("beforeunload", () => {
    if (saveTimer) persistNotesNow(true);
    flushPendingUndoCleanup();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && saveTimer) {
      persistNotesNow(true);
    }
  });

  // --- Bootstrap ---

  async function init() {
    initTheme();
    renderNotesList();
    renderEditor();

    if (window.location.protocol === "file:") {
      showInfoToast("Run 'node server.js' and open http://localhost:3000");
      return;
    }

    const status = await refreshAuthStatus();
    if (!status) return;

    if (status.authenticated && status.user) {
      await enterWorkspace(status.user);
      return;
    }

    await submitAuthEnter({ autoClaim: true });
  }

  init();
})();
