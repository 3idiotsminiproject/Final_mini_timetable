/**
 * Timetable Constraint Satisfaction Problem (CSP) Solver & Conflict Auditor
 */

class TimetableSolver {
  constructor(dataStore) {
    this.ds = dataStore;
  }

  /**
   * Run automated conflict-free timetable generation
   * Uses heuristic MRV (Minimum Remaining Values) + Backtracking with restarts
   */
  static signature(entries) {
    return (entries || []).map(e => [e.courseId, e.facultyId, e.roomId, e.day, e.periodId, e.duration || 1].join('|')).sort().join(';');
  }

  _parts(roomId) {
    const room = this.ds.getRooms().find(r => r.id === roomId);
    return room ? room.name.split('+') : [roomId];
  }

  _shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Independent check of every hard constraint. Returns a list of messages.
  validate(entries) {
    const { days, periods } = this.ds.getSettings();
    const errors = [], used = new Set(), load = {}, count = {};
    const find = (list, id) => list.find(x => x.id === id);
    for (const e of entries) {
      const c = find(this.ds.getCourses(), e.courseId), b = find(this.ds.getBatches(), e.batchId);
      const r = find(this.ds.getRooms(), e.roomId), dur = e.duration || 1;
      if (!c || !b || !r) { errors.push('Entry refers to a missing course, batch or room.'); continue; }
      const lab = (c.roomType || (c.isLab ? 'lab' : 'lecture')) === 'lab';
      if (lab !== (r.type === 'lab')) errors.push(`${c.code}: wrong room type (${r.name}).`);
      if (r.capacity < (b.studentCount || 40)) errors.push(`${r.name} is too small for ${b.name}.`);
      if (c.facultyId !== e.facultyId || c.batchId !== e.batchId) errors.push(`${c.code}: faculty or batch assignment changed.`);
      if (dur !== Math.max(1, c.duration || 1)) errors.push(`${c.code}: wrong session length.`);
      if (!days.includes(e.day)) errors.push(`${c.code}: ${e.day} is not a working day.`);
      const start = periods.findIndex(p => p.id === e.periodId);
      for (let o = 0; o < dur; o++) {
        const p = start < 0 ? null : periods[start + o];
        if (!p || p.isBreak) { errors.push(`${c.code}: crosses a break or leaves the day.`); break; }
        if (e.facultyId && this.ds.isFacultyUnavailable(e.facultyId, e.day, p.id)) errors.push(`${c.code}: faculty unavailable on ${e.day}.`);
        if (this.ds.isBatchFreeSlot(e.batchId, e.day, p.id)) errors.push(`${c.code}: placed in a free period of ${b.name} on ${e.day}.`);
        for (const [kind, id] of [['batch', e.batchId], ['faculty', e.facultyId], ...this._parts(e.roomId).map(n => ['room', n])]) {
          const key = `${kind}|${id}|${e.day}|${p.id}`;
          if (id && used.has(key)) errors.push(`${kind} clash on ${e.day}, period ${p.id} (${c.code}).`);
          used.add(key);
        }
      }
      if (e.facultyId) load[e.facultyId] = (load[e.facultyId] || 0) + dur;
      count[c.id] = (count[c.id] || 0) + 1;
    }
    for (const f of this.ds.getFaculty()) {
      if (f.maxHours && load[f.id] > f.maxHours) errors.push(`${f.name} exceeds ${f.maxHours} hours (${load[f.id]}).`);
    }
    for (const c of this.ds.getCourses()) {
      if (!find(this.ds.getBatches(), c.batchId)) continue;
      const dur = Math.max(1, c.duration || 1), hours = this.ds.getPlannedHoursForCourse(c);
      const need = hours > 0 ? Math.max(1, Math.round(hours / dur)) : 0;
      if ((count[c.id] || 0) !== need) errors.push(`${c.code}: ${count[c.id] || 0} of ${need} sessions scheduled.`);
    }
    errors.push(...this.fixedEntries().errors);
    this.missingLocks(entries).forEach(f => errors.push(`${this.ds.getCourseById(f.courseId).code}: locked ${f.day} slot not kept.`));
    return [...new Set(errors)];
  }

  // Locked classes as timetable entries, plus the reasons any of them is impossible
  fixedEntries() {
    const { days, periods } = this.ds.getSettings();
    const rooms = this.ds.getRooms(), used = {}, entries = [], errors = [], count = {};
    const list = [];
    this.ds.getCourses().forEach(c => (c.fixedSlots || []).forEach((f, i) => list.push({ c, f, i })));
    list.sort((x, y) => Number(!!y.f.roomId) - Number(!!x.f.roomId));
    for (const { c, f, i } of list) {
      const b = this.ds.getBatchById(c.batchId);
      if (!b) continue;
      const dur = Math.max(1, c.duration || 1), start = periods.findIndex(p => p.id === Number(f.periodId));
      const block = start < 0 ? [] : periods.slice(start, start + dur);
      const fac = this.ds.getFacultyById(c.facultyId);
      const fail = why => errors.push(`Locked ${c.code} (${b.name}, ${f.day}): ${why}.`);
      if (!days.includes(f.day) || block.length !== dur || block.some(p => p.isBreak)) { fail('does not fit between breaks on a working day'); continue; }
      if (block.some(p => this.ds.isBatchFreeSlot(b.id, f.day, p.id))) { fail('falls in a free period'); continue; }
      if (block.some(p => this.ds.isFacultyUnavailable(c.facultyId, f.day, p.id))) { fail(`${fac?.name} is unavailable`); continue; }
      const keys = (kind, id) => block.map(p => `${kind}|${id}|${f.day}|${p.id}`);
      const taken = (kind, id) => keys(kind, id).map(k => used[k]).find(Boolean);
      const other = taken('batch', b.id) || (c.facultyId && taken('faculty', c.facultyId));
      if (other) { fail(`clashes with locked ${other} (same class or teacher)`); continue; }
      const lab = (c.roomType || (c.isLab ? 'lab' : 'lecture')) === 'lab';
      const home = c.preferredRoom || b.defaultRoom;
      const fits = rooms.filter(r => lab === (r.type === 'lab') && r.capacity >= (b.studentCount || 40))
        .sort((x, y) => Number(y.id === home) - Number(x.id === home));
      const room = (f.roomId ? fits.filter(r => r.id === f.roomId) : fits)
        .find(r => this._parts(r.id).every(n => !taken('room', n)));
      if (!room) { fail('no suitable free room'); continue; }
      [...keys('batch', b.id), ...(c.facultyId ? keys('faculty', c.facultyId) : []),
        ...this._parts(room.id).flatMap(n => keys('room', n))].forEach(k => { used[k] = `${c.code} of ${b.name}`; });
      count[c.id] = (count[c.id] || 0) + 1;
      const hours = this.ds.getPlannedHoursForCourse(c);
      if (count[c.id] > (hours > 0 ? Math.max(1, Math.round(hours / dur)) : 0)) { fail('more locks than weekly hours'); continue; }
      entries.push({ id: `fixed_${c.id}_${i}`, unitId: `fixed_${c.id}_${i}`, batchId: b.id, courseId: c.id,
        facultyId: c.facultyId, roomId: room.id, pinnedRoom: f.roomId || null, day: f.day,
        periodId: Number(f.periodId), duration: dur, isLab: c.isLab || false, isFixed: true });
    }
    return { entries, errors };
  }

  missingLocks(entries) {
    return this.fixedEntries().entries.filter(f => !entries.some(e => e.courseId === f.courseId &&
      e.day === f.day && e.periodId === f.periodId && (!f.pinnedRoom || e.roomId === f.pinnedRoom)));
  }

  // Moves only the clashing classes; regenerates everything if that is not enough.
  // Returns { entries, moved } or null when no valid timetable is found.
  repair(entries) {
    this.rand = Math.random;
    const sig = e => [e.courseId, e.roomId, e.day, e.periodId].join('|');
    const before = new Set(entries.map(sig));
    const done = list => ({ entries: list, moved: list.filter(e => !before.has(sig(e))).length });

    // Widen what may move: clashing classes, then their sections, then their teachers too
    const first = this._patch(entries);
    if (first.ok) return done(first.entries);
    const batches = new Set(first.units.map(u => u.batchId));
    const teachers = new Set(first.units.map(u => u.facultyId).filter(Boolean));
    for (const release of [e => batches.has(e.batchId), e => batches.has(e.batchId) || teachers.has(e.facultyId)]) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const next = this._patch(entries.filter(e => !release(e)));
        if (next.ok) return done(next.entries);
      }
    }
    const full = this.generate({ avoid: new Set() });
    return full.success ? done(full.entries) : null;
  }

  // Keeps the classes that do not clash and places the rest around them
  _patch(entries) {
    const fixed = this.fixedEntries();
    if (fixed.errors.length) return { ok: false, units: [] };
    entries = [...fixed.entries, ...entries.map(e => ({ ...e, isFixed: false }))];
    const { days, periods } = this.ds.getSettings();
    const rooms = this.ds.getRooms();
    const state = { schedule: [], batchOccupied: {}, facultyOccupied: {}, roomOccupied: {}, batchDayCourseCount: {} };
    const need = {}, placed = {};
    this.ds.getCourses().forEach(c => {
      const hours = this.ds.getPlannedHoursForCourse(c);
      if (this.ds.getBatchById(c.batchId) && hours > 0) {
        need[c.id] = Math.max(1, Math.round(hours / Math.max(1, c.duration || 1)));
      }
    });

    // 1. Keep every class that does not clash with one already kept
    for (const e of [...entries].sort((a, b) => Number(!!b.isFixed) - Number(!!a.isFixed))) {
      const c = this.ds.getCourseById(e.courseId), r = this.ds.getRoomById(e.roomId);
      if (!c || !r || (placed[c.id] || 0) >= (need[c.id] || 0)) continue;
      const b = this.ds.getBatchById(c.batchId), dur = Math.max(1, c.duration || 1);
      const start = periods.findIndex(p => p.id === e.periodId);
      const block = start < 0 ? [] : periods.slice(start, start + dur);
      const lab = (c.roomType || (c.isLab ? 'lab' : 'lecture')) === 'lab';
      const ok = block.length === dur && days.includes(e.day) && lab === (r.type === 'lab') &&
        r.capacity >= (b.studentCount || 40) && c.facultyId === e.facultyId && (e.duration || 1) === dur &&
        block.every(p => !p.isBreak &&
          !this.ds.isBatchFreeSlot(c.batchId, e.day, p.id) &&
          !this.ds.isFacultyUnavailable(c.facultyId, e.day, p.id) &&
          !state.batchOccupied[`${c.batchId}_${e.day}_${p.id}`] &&
          !(c.facultyId && state.facultyOccupied[`${c.facultyId}_${e.day}_${p.id}`]) &&
          !this._parts(r.id).some(n => state.roomOccupied[`${n}_${e.day}_${p.id}`]));
      if (!ok) continue;
      this._applyPlacement({ unitId: e.id, courseId: c.id, batchId: c.batchId, facultyId: c.facultyId, duration: dur, isLab: e.isLab },
        { day: e.day, startPeriodId: e.periodId, periodIds: block.map(p => p.id), room: r }, state);
      state.schedule[state.schedule.length - 1] = e;
      placed[c.id] = (placed[c.id] || 0) + 1;
    }

    // 2. Place the remaining classes around the kept ones
    const units = [];
    Object.keys(need).forEach(id => {
      const c = this.ds.getCourseById(id), b = this.ds.getBatchById(c.batchId);
      for (let i = placed[id] || 0; i < need[id]; i++) {
        units.push({ unitId: `${id}_fix${Date.now()}_${i}`, courseId: id, batchId: c.batchId, facultyId: c.facultyId,
          isLab: c.isLab || false, duration: Math.max(1, c.duration || 1), totalSessions: need[id],
          roomType: c.roomType || (c.isLab ? 'lab' : 'lecture'), preferredRoom: c.preferredRoom || b.defaultRoom,
          studentCount: b.studentCount || 40 });
      }
    });
    const unavailable = {};
    this.ds.getFaculty().forEach(f => (f.unavailableSlots || []).forEach(s => {
      unavailable[`${f.id}_${s.day}_${s.periodId == null || s.periodId === 'ALL' ? 'ALL' : Number(s.periodId)}`] = true;
    }));
    let steps = 0;
    if (this._backtrack(units, state, days, periods, null, rooms, unavailable, true, () => ++steps > 20000) &&
        !this.validate(state.schedule).length) {
      return { ok: true, entries: state.schedule, units };
    }
    return { ok: false, units };
  }

  generate(options = {}) {
    let seed = (options.seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
    const usedSeed = seed;
    this.rand = () => { // mulberry32
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const avoid = options.avoid || new Set([TimetableSolver.signature(this.ds.getTimetable())]);
    const startTime = performance.now();
    const settings = this.ds.getSettings();
    const days = settings.days;
    // Academic periods (excluding lunch/breaks)
    const allPeriods = settings.periods;
    const academicPeriods = allPeriods.filter(p => !p.isBreak);
    const breakPeriodIds = new Set(allPeriods.filter(p => p.isBreak).map(p => p.id));

    const batches = this.ds.getBatches();
    const courses = this.ds.getCourses();
    const facultyList = this.ds.getFaculty();
    const rooms = this.ds.getRooms();

    // 1. Build faculty unavailability lookup and discrete units to schedule
    const facultyUnavailable = {}; // `${facId}_${day}_${periodId}` or `${facId}_${day}_ALL`
    const facultyBlockedCount = {};
    facultyList.forEach(fac => {
      const slots = Array.isArray(fac.unavailableSlots) ? fac.unavailableSlots : [];
      facultyBlockedCount[fac.id] = 0;
      slots.forEach(s => {
        if (!s || !s.day) return;
        if (s.periodId === null || s.periodId === undefined || s.periodId === "ALL") {
          facultyUnavailable[`${fac.id}_${s.day}_ALL`] = true;
          facultyBlockedCount[fac.id] += academicPeriods.length;
        } else {
          facultyUnavailable[`${fac.id}_${s.day}_${Number(s.periodId)}`] = true;
          facultyBlockedCount[fac.id] += 1;
        }
      });
    });

    // 1.5 Pre-place Fixed Course Slots into initial fixedState
    const fixedState = {
      schedule: [],
      batchOccupied: {},
      facultyOccupied: {},
      roomOccupied: {},
      batchDayCourseCount: {},
      unplacedUnits: []
    };

    const pickSuitableRooms = (roomType, preferredRoom, studentCount) => {
      let suitable = rooms.filter(r => {
        if (roomType === "lab" && r.type !== "lab") return false;
        if (roomType !== "lab" && r.type === "lab") return false;
        if (r.capacity < studentCount) return false;
        return true;
      });
      suitable.sort((a, b) => {
        if (a.id === preferredRoom) return -1;
        if (b.id === preferredRoom) return 1;
        return 0;
      });
      return suitable;
    };

    const fixed = this.fixedEntries();
    if (fixed.errors.length) {
      return { success: false, errors: fixed.errors, entries: [], conflicts: [] };
    }

    let units = [];
    courses.forEach(course => {
      const batch = batches.find(b => b.id === course.batchId);
      if (!batch) return;

      const duration = Math.max(1, course.duration || 1);
      const plannedHours = typeof this.ds.getPlannedHoursForCourse === "function"
        ? this.ds.getPlannedHoursForCourse(course)
        : (course.periodsPerWeek || duration);
      if (plannedHours <= 0) return;

      const totalSessions = Math.max(1, Math.round(plannedHours / duration));
      const roomType = course.roomType || (course.isLab ? "lab" : "lecture");
      const preferredRoom = course.preferredRoom || batch.defaultRoom || null;
      const studentCount = batch.studentCount || 40;

      const locked = fixed.entries.filter(e => e.courseId === course.id);
      locked.forEach(e => {
        const start = allPeriods.findIndex(p => p.id === e.periodId);
        this._applyPlacement(e, { day: e.day, startPeriodId: e.periodId, room: { id: e.roomId },
          periodIds: allPeriods.slice(start, start + duration).map(p => p.id) }, fixedState);
        fixedState.schedule[fixedState.schedule.length - 1] = e;
      });
      const placedFixedCount = locked.length;

      const remainingCount = Math.max(0, totalSessions - placedFixedCount);
      for (let i = 0; i < remainingCount; i++) {
        units.push({
          unitId: `${course.id}_${i}`,
          courseId: course.id,
          batchId: course.batchId,
          facultyId: course.facultyId,
          isLab: course.isLab || false,
          duration: duration,
          totalSessions: totalSessions,
          roomType: roomType,
          preferredRoom: preferredRoom,
          title: course.title,
          code: course.code,
          studentCount: studentCount
        });
      }
    });

    // Heuristic Sort (MRV):
    // 1. Multi-period / Labs first (most restrictive)
    // 2. Faculty with more unavailable constraints first
    // 3. High-demand faculty courses next
    const facultyLoad = {};
    units.forEach(u => {
      if (u.facultyId) {
        facultyLoad[u.facultyId] = (facultyLoad[u.facultyId] || 0) + u.duration;
      }
    });

    const preventContinuousFaculty = settings.preventContinuousFaculty !== false;
    const deadline = performance.now() + 8000;
    let bestResult = [...fixedState.schedule], minUnplaced = units.length, totalIterations = 0;
    let duplicate = null, found = false;

    const runPhase = (allowContinuous) => {
      for (let restart = 0; restart < 40 && performance.now() < deadline; restart++) {
        const state = {
          schedule: [...fixedState.schedule],
          batchOccupied: { ...fixedState.batchOccupied },
          facultyOccupied: { ...fixedState.facultyOccupied },
          roomOccupied: { ...fixedState.roomOccupied },
          batchDayCourseCount: { ...fixedState.batchDayCourseCount }
        };
        let iterations = 0;
        const success = this._backtrack(this._shuffle([...units]), state, days, allPeriods, breakPeriodIds, rooms,
          facultyUnavailable, allowContinuous, () => { totalIterations++; return ++iterations > 3000; });
        const unplaced = units.length - (state.schedule.length - fixedState.schedule.length);
        if (success) {
          if (!avoid.has(TimetableSolver.signature(state.schedule))) {
            bestResult = [...state.schedule]; minUnplaced = 0; found = true;
            return true;
          }
          duplicate = [...state.schedule];
        } else if (unplaced < minUnplaced) {
          minUnplaced = unplaced;
          bestResult = [...state.schedule];
        }
      }
      return false;
    };

    const solvedCleanly = preventContinuousFaculty && runPhase(false);
    if (!found) runPhase(true);
    if (!found && duplicate) { bestResult = duplicate; minUnplaced = 0; }

    const durationMs = Math.round(performance.now() - startTime);

    // Audit generated schedule
    const conflicts = this.auditSchedule(bestResult);
    const errors = this.validate(bestResult);
    const continuousFacultyCount = this.countContinuousFacultyTransitions(bestResult || []);

    return {
      success: errors.length === 0,
      errors,
      isDuplicate: !found && !!duplicate,
      seed: usedSeed,
      entries: bestResult || [],
      unplacedCount: minUnplaced,
      totalUnits: units.length,
      iterations: totalIterations,
      durationMs: durationMs,
      conflicts: conflicts,
      continuousFacultyCount,
      usedExtremeContinuousFallback: preventContinuousFaculty && !solvedCleanly && continuousFacultyCount > 0
    };
  }

  /**
   * Internal recursive backtrack search
   */
  // Backtracking with MRV; ties break randomly because units arrive shuffled.
  _backtrack(units, state, days, allPeriods, breakPeriodIds, rooms, facultyUnavailable, allowContinuous, limit) {
    if (!units.length) return true;
    if (limit()) return false;
    const cache = new Map();
    let index = -1, candidates = null;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!cache.has(u.courseId)) cache.set(u.courseId, this._getCandidates(u, state, days, allPeriods, breakPeriodIds, rooms, facultyUnavailable, allowContinuous));
      const c = cache.get(u.courseId);
      if (!c.length) return false;
      if (!candidates || c.length < candidates.length || (c.length === candidates.length && u.duration > units[index].duration)) {
        index = i; candidates = c;
      }
    }
    const unit = units[index], rest = units.filter((_, i) => i !== index);
    for (const cand of candidates) {
      this._applyPlacement(unit, cand, state);
      if (this._backtrack(rest, state, days, allPeriods, breakPeriodIds, rooms, facultyUnavailable, allowContinuous, limit)) return true;
      this._revertPlacement(unit, cand, state);
      if (limit()) return false;
    }
    return false;
  }

  _hasAdjacentFacultyClass(facultyId, day, pIdx, duration, allPeriods, facultyOccupied) {
    if (!facultyId) return false;
    // Check slot immediately before this block (only if not separated by a break)
    if (pIdx - 1 >= 0 && !allPeriods[pIdx - 1].isBreak) {
      const leftPid = allPeriods[pIdx - 1].id;
      if (facultyOccupied[`${facultyId}_${day}_${leftPid}`]) return true;
    }
    // Check slot immediately after this block (only if not separated by a break)
    if (pIdx + duration < allPeriods.length && !allPeriods[pIdx + duration].isBreak) {
      const rightPid = allPeriods[pIdx + duration].id;
      if (facultyOccupied[`${facultyId}_${day}_${rightPid}`]) return true;
    }
    return false;
  }

  _getCandidates(unit, state, days, allPeriods, breakPeriodIds, rooms, facultyUnavailable, allowContinuousFaculty = false) {
    const preferredCandidates = [];
    const fallbackContinuousCandidates = [];
    const duration = unit.duration;

    // Filter suitable rooms
    let suitableRooms = rooms.filter(r => {
      // Match room type: lab needs lab; lecture needs lecture or auditorium
      if (unit.roomType === "lab" && r.type !== "lab") return false;
      if (unit.roomType !== "lab" && r.type === "lab") return false;
      // Room capacity
      if (r.capacity < unit.studentCount) return false;
      return true;
    });

    for (const day of days) {
      // Hard constraint: faculty unavailable for the entire day
      if (unit.facultyId && facultyUnavailable[`${unit.facultyId}_${day}_ALL`]) {
        continue;
      }

      // Soft constraint: keep courses distributed across days (allow >1 only if sessions > working days)
      const maxSameDay = Math.max(1, Math.ceil((unit.totalSessions || 1) / Math.max(1, days.length)));
      const courseCountToday = state.batchDayCourseCount[`${unit.batchId}_${day}_${unit.courseId}`] || 0;
      if (courseCountToday >= maxSameDay) {
        continue;
      }

      // Loop through periods
      for (let pIdx = 0; pIdx < allPeriods.length; pIdx++) {
        const startPeriod = allPeriods[pIdx];
        if (startPeriod.isBreak) continue;

        // Check if continuous block fits without crossing breaks or end of day
        if (pIdx + duration > allPeriods.length) continue;

        let blockValid = true;
        let periodIdsInBlock = [];

        for (let offset = 0; offset < duration; offset++) {
          const currentP = allPeriods[pIdx + offset];
          if (currentP.isBreak) {
            blockValid = false;
            break;
          }
          periodIdsInBlock.push(currentP.id);
        }

        if (!blockValid) continue;

        // Check Batch and Faculty availability (including faculty unavailable slots) for all slots in block
        let isBatchFree = true;
        let isFacultyFree = true;

        for (const pId of periodIdsInBlock) {
          if (state.batchOccupied[`${unit.batchId}_${day}_${pId}`] || this.ds.isBatchFreeSlot(unit.batchId, day, pId)) {
            isBatchFree = false;
            break;
          }
          if (unit.facultyId && (
            state.facultyOccupied[`${unit.facultyId}_${day}_${pId}`] ||
            facultyUnavailable[`${unit.facultyId}_${day}_${pId}`]
          )) {
            isFacultyFree = false;
            break;
          }
        }

        if (!isBatchFree || !isFacultyFree) continue;

        const isContinuous = this._hasAdjacentFacultyClass(
          unit.facultyId,
          day,
          pIdx,
          duration,
          allPeriods,
          state.facultyOccupied
        );
        if (isContinuous && !allowContinuousFaculty) {
          continue;
        }

        // Find an available suitable room for the block
        const home = suitableRooms.find(r => r.id === unit.preferredRoom);
        const order = home && unit.roomType === 'lab' ? [home]
          : [...(home ? [home] : []), ...this._shuffle(suitableRooms.filter(r => r !== home))];
        for (const room of order) {
          let isRoomFree = true;
          for (const pId of periodIdsInBlock) {
            if (this._parts(room.id).some(n => state.roomOccupied[`${n}_${day}_${pId}`])) {
              isRoomFree = false;
              break;
            }
          }

          if (isRoomFree) {
            const candObj = {
              day: day,
              startPeriodId: startPeriod.id,
              periodIds: periodIdsInBlock,
              room: room
            };
            if (isContinuous) {
              fallbackContinuousCandidates.push(candObj);
            } else {
              preferredCandidates.push(candObj);
            }
            break; // Found best room for this slot, avoid duplicate slot candidates
          }
        }
      }
    }

    // Always try non-continuous (alternating) slots first, and continuous slots only as extreme fallback
    return [...this._shuffle(preferredCandidates), ...this._shuffle(fallbackContinuousCandidates)];
  }

  _applyPlacement(unit, cand, state) {
    const entryId = "entry_" + unit.unitId;
    const entry = {
      id: entryId,
      batchId: unit.batchId,
      courseId: unit.courseId,
      facultyId: unit.facultyId,
      roomId: cand.room.id,
      day: cand.day,
      periodId: cand.startPeriodId,
      duration: unit.duration,
      isLab: unit.isLab
    };

    state.schedule.push(entry);

    for (const pId of cand.periodIds) {
      state.batchOccupied[`${unit.batchId}_${cand.day}_${pId}`] = true;
      if (unit.facultyId) {
        state.facultyOccupied[`${unit.facultyId}_${cand.day}_${pId}`] = true;
      }
      this._parts(cand.room.id).forEach(n => { state.roomOccupied[`${n}_${cand.day}_${pId}`] = true; });
    }

    const key = `${unit.batchId}_${cand.day}_${unit.courseId}`;
    state.batchDayCourseCount[key] = (state.batchDayCourseCount[key] || 0) + 1;
  }

  _revertPlacement(unit, cand, state) {
    state.schedule.pop();

    for (const pId of cand.periodIds) {
      delete state.batchOccupied[`${unit.batchId}_${cand.day}_${pId}`];
      if (unit.facultyId) {
        delete state.facultyOccupied[`${unit.facultyId}_${cand.day}_${pId}`];
      }
      this._parts(cand.room.id).forEach(n => { delete state.roomOccupied[`${n}_${cand.day}_${pId}`]; });
    }

    const key = `${unit.batchId}_${cand.day}_${unit.courseId}`;
    state.batchDayCourseCount[key] = (state.batchDayCourseCount[key] || 1) - 1;
    if (state.batchDayCourseCount[key] <= 0) {
      delete state.batchDayCourseCount[key];
    }
  }

  /**
   * Audit an existing schedule and identify ALL hard and soft constraint violations
   */
  auditSchedule(timetableEntries) {
    const entries = timetableEntries || this.ds.getTimetable();
    const settings = this.ds.getSettings();
    const allPeriods = settings.periods;
    const breakPeriodIds = new Set(allPeriods.filter(p => p.isBreak).map(p => p.id));
    const conflicts = [];

    // Map: slotKey => list of entries occupying it
    const batchMap = {};
    const facultyMap = {};
    const roomMap = {};

    entries.forEach(entry => {
      const duration = entry.duration || 1;
      const startPIndex = allPeriods.findIndex(p => p.id === entry.periodId);
      if (startPIndex === -1) return;

      for (let offset = 0; offset < duration; offset++) {
        const pObj = allPeriods[startPIndex + offset];
        if (!pObj) continue;
        const pId = pObj.id;

        // Check if scheduled during a break
        if (breakPeriodIds.has(pId)) {
          conflicts.push({
            type: "BREAK_OVERLAP",
            severity: "critical",
            entryId: entry.id,
            message: `Class is scheduled during break period (${pObj.label}) on ${entry.day}.`,
            details: entry
          });
        }

        if (this.ds.isBatchFreeSlot(entry.batchId, entry.day, pId)) {
          conflicts.push({
            type: "FREE_PERIOD_VIOLATION",
            severity: "critical",
            entryId: entry.id,
            message: `Class is scheduled in a free period (${pObj.label}) on ${entry.day}.`,
            details: entry
          });
        }

        // Batch clash
        const bKey = `${entry.batchId}_${entry.day}_${pId}`;
        if (!batchMap[bKey]) batchMap[bKey] = [];
        batchMap[bKey].push(entry);

        // Faculty clash & availability check
        if (entry.facultyId) {
          const fKey = `${entry.facultyId}_${entry.day}_${pId}`;
          if (!facultyMap[fKey]) facultyMap[fKey] = [];
          facultyMap[fKey].push(entry);

          if (typeof this.ds.isFacultyUnavailable === "function" && this.ds.isFacultyUnavailable(entry.facultyId, entry.day, pId)) {
            const fac = this.ds.getFacultyById(entry.facultyId);
            const facName = fac ? fac.name : entry.facultyId;
            conflicts.push({
              type: "FACULTY_UNAVAILABLE",
              severity: "critical",
              entryId: entry.id,
              message: `Unavailable slot violation: ${facName} marked ${entry.day} (${pObj.label}) as unavailable and cannot take class.`,
              details: entry
            });
          }
        }

        // Room clash
        if (entry.roomId) {
          const rKey = `${entry.roomId}_${entry.day}_${pId}`;
          if (!roomMap[rKey]) roomMap[rKey] = [];
          roomMap[rKey].push(entry);
        }
      }

      // Check room type mismatch
      const course = this.ds.getCourseById(entry.courseId);
      const room = this.ds.getRoomById(entry.roomId);
      const batch = this.ds.getBatchById(entry.batchId);

      if (course && room) {
        if (course.isLab && room.type !== "lab") {
          conflicts.push({
            type: "LAB_ROOM_MISMATCH",
            severity: "warning",
            entryId: entry.id,
            message: `Lab course '${course.title}' is assigned to non-lab room '${room.name}'.`,
            details: entry
          });
        }
        if (batch && room.capacity < batch.studentCount) {
          conflicts.push({
            type: "ROOM_CAPACITY_EXCEEDED",
            severity: "warning",
            entryId: entry.id,
            message: `Room '${room.name}' capacity (${room.capacity}) is lower than batch strength (${batch.studentCount}).`,
            details: entry
          });
        }
      }
    });

    // Check Batch Overlaps
    Object.keys(batchMap).forEach(key => {
      const list = batchMap[key];
      if (list.length > 1) {
        const batch = this.ds.getBatchById(list[0].batchId);
        const batchName = batch ? batch.name : list[0].batchId;
        conflicts.push({
          type: "BATCH_DOUBLE_BOOKING",
          severity: "critical",
          message: `Class overlap: '${batchName}' has ${list.length} conflicting classes scheduled at ${key.split("_")[1]} period.`,
          entries: list
        });
      }
    });

    // Check Faculty Overlaps
    Object.keys(facultyMap).forEach(key => {
      const list = facultyMap[key];
      if (list.length > 1) {
        const fac = this.ds.getFacultyById(list[0].facultyId);
        const facName = fac ? fac.name : list[0].facultyId;
        const [facId, day, pId] = key.split("_");
        conflicts.push({
          type: "FACULTY_DOUBLE_BOOKING",
          severity: "critical",
          message: `Instructor clash: ${facName} is assigned to teach multiple classes simultaneously on ${day} (Period ID ${pId}).`,
          entries: list
        });
      }
    });

    // Check Room Overlaps
    Object.keys(roomMap).forEach(key => {
      const list = roomMap[key];
      if (list.length > 1) {
        const room = this.ds.getRoomById(list[0].roomId);
        const roomName = room ? room.name : list[0].roomId;
        const [rId, day, pId] = key.split("_");
        conflicts.push({
          type: "ROOM_DOUBLE_BOOKING",
          severity: "critical",
          message: `Room clash: ${roomName} is double-booked by multiple batches on ${day} (Period ID ${pId}).`,
          entries: list
        });
      }
    });

    return conflicts;
  }

  /**
   * Count how many times a faculty has two separate classes back-to-back without a break
   */
  countContinuousFacultyTransitions(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return 0;
    const settings = this.ds.getSettings();
    const allPeriods = settings.periods || [];
    const days = settings.days || [];

    // Map `${facultyId}_${day}_${pIdx}` => entry.id
    const slotOwner = {};
    entries.forEach(entry => {
      if (!entry.facultyId) return;
      const startIdx = allPeriods.findIndex(p => p.id === entry.periodId);
      if (startIdx === -1) return;
      const dur = entry.duration || 1;
      for (let off = 0; off < dur; off++) {
        if (allPeriods[startIdx + off]) {
          slotOwner[`${entry.facultyId}_${entry.day}_${startIdx + off}`] = entry.id;
        }
      }
    });

    const facultyIds = new Set(entries.map(e => e.facultyId).filter(Boolean));
    let transitions = 0;

    facultyIds.forEach(fid => {
      days.forEach(day => {
        for (let i = 0; i < allPeriods.length - 1; i++) {
          if (allPeriods[i].isBreak || allPeriods[i + 1].isBreak) continue;
          const curId = slotOwner[`${fid}_${day}_${i}`];
          const nextId = slotOwner[`${fid}_${day}_${i + 1}`];
          if (curId && nextId && curId !== nextId) {
            transitions++;
          }
        }
      });
    });

    return transitions;
  }

  /**
   * Check whether placing/moving an entry creates a back-to-back class for its faculty
   */
  wouldCauseContinuousFacultyClass(proposedEntry, ignoreEntryId = null) {
    if (!proposedEntry || !proposedEntry.facultyId) return false;
    const settings = this.ds.getSettings();
    const allPeriods = settings.periods || [];
    const pIdx = allPeriods.findIndex(p => p.id === proposedEntry.periodId);
    if (pIdx === -1) return false;

    const existing = this.ds.getTimetable().filter(
      e => e.id !== ignoreEntryId && e.facultyId === proposedEntry.facultyId && e.day === proposedEntry.day
    );

    const facultyOccupied = {};
    existing.forEach(e => {
      const idx = allPeriods.findIndex(p => p.id === e.periodId);
      if (idx === -1) return;
      const dur = e.duration || 1;
      for (let off = 0; off < dur; off++) {
        if (allPeriods[idx + off]) {
          facultyOccupied[`${e.facultyId}_${e.day}_${allPeriods[idx + off].id}`] = true;
        }
      }
    });

    return this._hasAdjacentFacultyClass(
      proposedEntry.facultyId,
      proposedEntry.day,
      pIdx,
      proposedEntry.duration || 1,
      allPeriods,
      facultyOccupied
    );
  }

  /**
   * Quick clash check for single slot assignment / manual drag-drop
   */
  checkSinglePlacementClash(proposedEntry, ignoreEntryId = null) {
    const existing = this.ds.getTimetable().filter(e => e.id !== ignoreEntryId);
    const simulated = [...existing, proposedEntry];
    const allConflicts = this.auditSchedule(simulated);
    const relevant = allConflicts.filter(c => {
      if (c.entryId === proposedEntry.id) return true;
      if (c.entries && c.entries.some(e => e.id === proposedEntry.id || (e.courseId === proposedEntry.courseId && e.day === proposedEntry.day))) return true;
      return false;
    });

    return {
      hasClash: relevant.length > 0,
      conflicts: relevant,
      continuousWarning: this.wouldCauseContinuousFacultyClass(proposedEntry, ignoreEntryId)
    };
  }
}

if (typeof globalThis !== "undefined") {
  globalThis.TimetableSolver = TimetableSolver;
}
