
// Compact tables transcribed from the department notice board (Odd semester 2026).
const LAB3 = "C320+C325", LAB5 = "C117+C108", LAB7 = "C320/C108 (7th sem)";
// section: semester, name, home room, number of lab groups, faculty in course order
const SECTIONS = [
  [3,"A","D110",4,["Dr. Latha D N","Mrs. Arathi P","Dr. Harish G","Mrs. Jayalakshmi K","Dr. Praveena M V"]],
  [3,"B","C209",3,["Dr. Prabhavati Angadi","Mrs. Vinutha M S","Dr. Harish G","Mrs. Jayalakshmi K","Mrs. Yashaswini H M"]],
  [3,"C","C211",3,["Dr. Divya Darshini","Mrs. Vinutha M S","Mrs. Vaibhavi P","Mrs. Sunanda V K","Mrs. Pushpaveni H P"]],
  [3,"D","C213",3,["Dr. Divya Darshini","Mrs. Arathi P","Mrs. Vaibhavi P","Mrs. Sunanda V K","Mrs. Pushpaveni H P"]],
  [5,"A","C326",4,["Dr. Leena Giri G","Dr. Vinod Kumar K P","Dr. Madhu B","Dr. Praveena M V","Prof. Komala N","Dr. Ashwini L K"]],
  [5,"B","C110",3,["Dr. Leena Giri G","Dr. Vinod Kumar K P","Dr. Madhu B","Mrs. Yashaswini H M","Prof. Komala N","Dr. Syed Abu Sayeed Mohammed"]],
  [5,"C","C107",3,["Prof. Poornima R D","New Staff (CGIP)","Prof. Uma K M","Mrs. Yashaswini H M","Prof. Veena Potdar","Prof. S B Ankesh"]],
  [5,"D","C116",3,["Prof. Poornima R D","New Staff (CGIP)","Prof. Uma K M","Mrs. Yashaswini H M","Prof. Sandya M","Dr. Sowmyashree T"]],
  [7,"A","C119",3,["Dr. Smitha Shekar B","Dr. Asha K N","Dr. Asha Rani K P","Dr. Suresha D"]],
  [7,"B",null,3,["Dr. Smitha Shekar B","Dr. Asha K N","Dr. Gowrishankar S","Dr. Suresha D"]],
  [7,"C","C122",3,["Prof. Lavanya Santhosh","Dr. Nandini N","Dr. Srinivasa A H","Dr. Aravinda H T"]]
];
// course: code, title, type, credits, periods per week, session length, faculty index, lab room, fixed Saturday
const COURSES = {
  3: [["1BMAT301B","Maths (Probability & Statistics)","ASC",4,4,1,0],["1BSCU302","DDCO","IPCC",4,3,1,1],["1BSCST303","DSA","PCC",4,3,1,2],
      ["1BSCST304","Operating Systems","PCC",3,3,1,3],["1BSCST305","Java Programming","PCC",3,3,1,4],["LAB3","DDCO / DS Lab","PCCL",1,0,2,null,LAB3],
      ["1BSCSL307A","Project Management with GIT","AEC",1,2,2],["1BCDN309","Aptitude and Verbal Skills","MC",0,2,2],["DSAT","DSA Tutorial","PCC",0,2,2,2],
      ["NSS3","NSS / PS / Yoga / Music","NCMC",0,2,2],["DIP","DIP Maths","ASC",0,1,1],["1BSCSCP308","Community Project","SDC",1,2,2,null,null,true]],
  5: [["CST501","Management & Entrepreneurship","HSMS",3,3,1,0],["CSU502","Computer Graphics & Image Processing","IPCC",4,3,1,1],["CST503","Computer Networks","PCC",4,4,1,2],
      ["CST505","Java / Unix Programming","PEC",3,3,1,3],["RMT507","Research Methodology & IPR","AEC",3,3,1,4],["CVT508","Environmental Studies","MC",2,2,1,5],
      ["CSL504","NW / CGIP Lab","PCCL",1,0,2,null,LAB5],["CSM506","Mini Project","PROJ",2,6,2],["CDN509","Aptitude and Verbal Ability","HS",0,2,2],
      ["NSS5","NSS / PE / Yoga","MC",0,2,2,null,null,true]],
  7: [["22CSU701","Applied Internet of Things","IPCC",4,3,1,0],["22CSU702","Big Data Analytics","IPCC",4,3,1,1],["22CST703","Building Microservices","PCC",4,3,1,2],
      ["22CST704B","Cryptography & Network Security","PEC",3,3,1,3],["22XXT705X","Open Elective","OEC",3,3,1],["LAB7","AIOT / BDA Lab","IPCC",0,0,2,null,LAB7],
      ["22CSP706","Major Project Phase-II","PROJ",6,10,2]]
};

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "_");
const COLORS = ["#2563EB","#0D9488","#7C3AED","#DC2626","#D97706","#059669","#DB2777","#4F46E5"];
const roomNames = [...SECTIONS.map(s => s[2]).filter(Boolean), "C320", "C325", "C117", "C108", LAB3, LAB5, LAB7];
const rooms = roomNames.map(name => ({ id: "room_" + slug(name), name, building: "CSE Block", capacity: 70, type: [LAB3, LAB5, LAB7, "C320", "C325", "C117", "C108"].includes(name) ? "lab" : "lecture" }));
const faculty = [...new Set(SECTIONS.flatMap(s => s[4]))].map((name, i) => ({ id: "fac_" + slug(name), name, designation: "Faculty", dept: "dept_cse", email: "", maxHours: 24, color: COLORS[i % 8], unavailableSlots: [] }));
const batches = SECTIONS.map(([sem, sec, home]) => ({ id: `batch_cs_${sem}${sec.toLowerCase()}`, name: `B.E. CSE - ${sem}${sem === 3 ? "rd" : "th"} Sem (Sec ${sec})`, dept: "dept_cse", semester: sem, section: sec, studentCount: 60, defaultRoom: home ? "room_" + slug(home) : "" }));
const courses = SECTIONS.flatMap(([sem, sec, home, groups, staff], n) => COURSES[sem].map(([code, title, courseType, credits, hours, duration, fi, lab, fixed], i) => ({
  id: `course_${slug(code)}_${sem}${sec.toLowerCase()}`, batchId: batches[n].id, code, title, courseType, credits, autoHoursFromCredits: false,
  facultyId: fi == null ? null : "fac_" + slug(staff[fi]), periodsPerWeek: lab ? groups * 2 : hours, isLab: !!lab, duration,
  roomType: lab ? "lab" : "lecture", preferredRoom: lab ? "room_" + slug(lab) : batches[n].defaultRoom, color: COLORS[i % 8],
  fixedSlots: fixed ? [{ day: "Saturday", periodId: 1 }] : []
})));

const SAMPLE_UNIVERSITY_DATA = {
  institution: {
    name: "Dr. Ambedkar Institute of Technology",
    subtitle: "(An Autonomous Institution, Aided by Government of Karnataka, Affiliated to Visvesvaraya Technological University, Belagavi)",
    address: "Near JnanaBharathi Campus, Mallathahalli, Bengaluru - 560 056",
    school: "School of Computer Science and Engineering",
    programme: "Computer Science and Engineering Programme",
    wefDate: "08/09/2026",
    docDate: "08/09/2026",
    term: "Odd Semester 2026-2027 (W.E.F: 08/09/2026)",
    departmentDefault: "dept_cse"
  },
  settings: {
    days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    periods: [
      { id: 1, label: "Session - 1", startTime: "09:00", endTime: "09:55", isBreak: false },
      { id: 2, label: "Session - 2", startTime: "09:55", endTime: "10:50", isBreak: false },
      { id: 3, label: "Tea Break", startTime: "10:50", endTime: "11:10", isBreak: true },
      { id: 4, label: "Session - 3", startTime: "11:10", endTime: "12:05", isBreak: false },
      { id: 5, label: "Session - 4", startTime: "12:05", endTime: "01:00", isBreak: false },
      { id: 6, label: "Lunch Break", startTime: "01:00", endTime: "01:45", isBreak: true },
      { id: 7, label: "Session - 5", startTime: "01:45", endTime: "02:40", isBreak: false },
      { id: 8, label: "Session - 6", startTime: "02:40", endTime: "03:35", isBreak: false },
      { id: 9, label: "Session - 7", startTime: "03:35", endTime: "04:30", isBreak: false }
    ],
    maxDailyLecturesPerBatch: 6,
    maxConsecutiveLecturesPerTeacher: 1,
    preventContinuousFaculty: true
  },
  departments: [{ id: "dept_cse", name: "School of Computer Science and Engineering", code: "CSE" }],
  rooms,
  faculty,
  batches,
  courses
};

if (typeof globalThis !== "undefined") {
  globalThis.SAMPLE_UNIVERSITY_DATA = SAMPLE_UNIVERSITY_DATA;
}
