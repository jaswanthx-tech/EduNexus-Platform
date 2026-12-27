/**
 * Safe demonstration data for public EduAgent UHV prototype deployment.
 */

window.PORTAL_DATA = window.PORTAL_DATA || {};

window.PORTAL_DATA.STUDENT_DATA = {
  "fullName": "Demo Student",
  "roleBadge": "B.Tech Student \u00b7 CSE-CORE",
  "tagline": "Aspiring Software Engineer \u00b7 Academic Prototype Demo Account",
  "metrics": [
    {
      "label": "Department",
      "value": "CSE-CORE"
    },
    {
      "label": "Root / Home",
      "value": "Demo Region"
    },
    {
      "label": "Current CGPA",
      "value": "8.4"
    },
    {
      "label": "Target CGPA",
      "value": "9.5"
    },
    {
      "label": "Hackathon",
      "value": "Campus Finalist"
    }
  ],
  "personalBlocks": [
    {
      "id": "root-origin",
      "icon": "\ud83d\udccd",
      "category": "Personal Identity",
      "title": "Place I Belong To (Root)",
      "summary": "Demo Region \u2014 grounded in curiosity, discipline, and community values.",
      "details": [
        {
          "label": "Native Region",
          "value": "Demo Region (Placeholder)"
        },
        {
          "label": "Values",
          "value": "Respect for learning, consistency, and teamwork."
        }
      ]
    },
    {
      "id": "department",
      "icon": "\ud83d\udcbb",
      "category": "Academic Track",
      "title": "Department Joined",
      "summary": "CSE-CORE \u2014 Data Structures, Algorithms, and Full-Stack Development.",
      "details": [
        {
          "label": "Department",
          "value": "Computer Science & Engineering (CSE-CORE)"
        },
        {
          "label": "Academic Standing",
          "value": "Current CGPA: 8.4 (Target: 9.5)"
        }
      ]
    },
    {
      "id": "hobby-interest",
      "icon": "\ud83c\udfcb\ufe0f",
      "category": "Lifestyle & Wellness",
      "title": "Hobby & Personal Interest",
      "summary": "Problem-solving, fitness, and collaborative coding projects.",
      "details": [
        {
          "label": "Primary Interest",
          "value": "Software engineering and physical fitness"
        }
      ]
    }
  ],
  "batchmates": [
    {
      "id": "peer-1",
      "initials": "A1",
      "name": "Demo Peer One",
      "dept": "CSE-CORE",
      "root": "City A",
      "strength": "Backend APIs & SQL",
      "story": "Collaborates on academic coding labs and hackathon prototypes."
    },
    {
      "id": "peer-2",
      "initials": "A2",
      "name": "Demo Peer Two",
      "dept": "CSE-CORE",
      "root": "City B",
      "strength": "Frontend UI & Accessibility",
      "story": "Focuses on responsive design and clean user workflows."
    },
    {
      "id": "peer-3",
      "initials": "A3",
      "name": "Demo Peer Three",
      "dept": "CSE-CORE",
      "root": "City C",
      "strength": "Algorithms & Testing",
      "story": "Helps organize weekly peer study groups."
    },
    {
      "id": "peer-4",
      "initials": "A4",
      "name": "Demo Peer Four",
      "dept": "CSE-CORE",
      "root": "City D",
      "strength": "Documentation & Presentations",
      "story": "Leads project documentation and technical demos."
    },
    {
      "id": "peer-5",
      "initials": "A5",
      "name": "Demo Peer Five",
      "dept": "CSE-CORE",
      "root": "City E",
      "strength": "Cloud & DevOps Basics",
      "story": "Supports deployment testing and version control."
    }
  ],
  "visionBlocks": [
    {
      "id": "aspirations",
      "icon": "\ud83c\udfaf",
      "category": "Aspirations",
      "title": "Personal & Career Aspirations",
      "summary": "Build reliable software systems while maintaining harmony in personal and academic life.",
      "items": [
        "Become a skilled Software Developer.",
        "Maintain consistent academic growth.",
        "Strengthen communication and teamwork."
      ]
    },
    {
      "id": "expectations",
      "icon": "\ud83e\udd1d",
      "category": "Expectations",
      "title": "Family & Friends' Expectations",
      "summary": "Responsibility, integrity, and steady progress.",
      "items": [
        "Complete degree with strong fundamentals.",
        "Be a dependable teammate and friend."
      ]
    },
    {
      "id": "nation-hopes",
      "icon": "\ud83c\uddee\ud83c\uddf3",
      "category": "Nation's Hopes",
      "title": "Hopes the Nation Has From Me",
      "summary": "Ethical innovation and responsible citizenship.",
      "items": [
        "Apply technology to solve real societal problems.",
        "Uphold honesty and sustainability."
      ]
    }
  ],
  "achievements": [
    {
      "id": "ach-1",
      "icon": "\ud83c\udfc6",
      "tag": "Hackathon",
      "title": "Campus Hackathon Finalist",
      "impact": "Built a working prototype with a 4-member student team.",
      "detail": "Demonstration achievement for public prototype."
    },
    {
      "id": "ach-2",
      "icon": "\ud83d\udcbb",
      "tag": "Engineering",
      "title": "Full-Stack Academic Project",
      "impact": "Designed REST APIs and responsive frontend views.",
      "detail": "Demonstration achievement for public prototype."
    }
  ],
  "reflectionBlocks": [
    {
      "id": "concerns",
      "icon": "\ud83d\udccc",
      "category": "Concerns",
      "title": "Academic & Career Concerns",
      "summary": "Balancing coursework, placement preparation, and wellbeing.",
      "items": [
        "Improving problem-solving speed in DAA.",
        "Managing time effectively across projects."
      ]
    },
    {
      "id": "questions",
      "icon": "\u2753",
      "category": "Questions",
      "title": "Questions & Self-Exploration",
      "summary": "Aligning career goals with lasting happiness and right understanding.",
      "items": [
        "How do we balance professional ambition with inner harmony?"
      ]
    }
  ],
  "assignmentTable": {
    "columns": [
      "Aspirations",
      "Achievements",
      "Concerns"
    ],
    "rows": [
      [
        "Become a professional Software Developer.",
        "Built full-stack academic projects.",
        "Improving programming & DAA fluency."
      ],
      [
        "Target CGPA: 9.5.",
        "Campus Hackathon Finalist.",
        "Balancing academics, projects, and health."
      ]
    ]
  }
};

window.PORTAL_DATA.FACULTY_DATA = {
  "fullName": "Dr. Demo Faculty",
  "designation": "Assistant Professor",
  "department": "Department of Computer Science and Systems Engineering",
  "school": "School of Computer Science & Engineering",
  "campus": "Demo Campus",
  "origin": "Demo City",
  "email": "faculty@example.edu",
  "highestDegree": "Ph.D.",
  "metrics": [
    {
      "label": "Highest Degree",
      "value": "Ph.D."
    },
    {
      "label": "Designation",
      "value": "Assistant Professor"
    },
    {
      "label": "Publications",
      "value": "3 Sample Papers"
    },
    {
      "label": "Focus Areas",
      "value": "4 Research Domains"
    }
  ],
  "profileBlocks": [
    {
      "id": "fac-phd",
      "icon": "\ud83c\udf93",
      "category": "Doctoral Research",
      "title": "Ph.D. in Computer Science",
      "summary": "Distributed systems, cloud computing, and intelligent educational tools.",
      "details": [
        {
          "label": "Degree",
          "value": "Ph.D."
        },
        {
          "label": "Email",
          "value": "faculty@example.edu"
        }
      ]
    }
  ],
  "researchInterests": [
    {
      "id": "ri-1",
      "icon": "\u2601\ufe0f",
      "title": "Cloud Computing",
      "summary": "Scalable architectures and resource scheduling."
    },
    {
      "id": "ri-2",
      "icon": "\ud83e\udd16",
      "title": "Machine Learning",
      "summary": "Applied predictive modeling and educational analytics."
    }
  ],
  "publications": [
    {
      "id": "pub-1",
      "year": "Sample",
      "title": "Scalable Resource Scheduling in Cloud Clusters",
      "venue": "Demo Journal",
      "summary": "Sample publication entry for the public prototype."
    }
  ],
  "visionBlocks": [
    {
      "id": "fac-vision-1",
      "icon": "\ud83d\udcd8",
      "category": "Teaching",
      "title": "Student-Centered Mentorship",
      "summary": "Combining technical rigor with Universal Human Values.",
      "items": [
        "Guide students on projects and ethical engineering.",
        "Provide constructive assignment feedback."
      ]
    }
  ],
  "overviewTable": {
    "columns": [
      "Credentials",
      "Publications",
      "Research Focus"
    ],
    "rows": [
      [
        "Ph.D. in Computer Science",
        "Scalable Resource Scheduling",
        "Cloud Computing & ML"
      ]
    ]
  }
};

window.PORTAL_DATA.LEARNING_DATA = {
  "title": "Learning & Assignments Workspace",
  "subtitle": "Session-wise classroom explorations, structured reflections, and tracked course assignments.",
  "sessions": [
    {
      "id": "session-1-2",
      "shortLabel": "Sessions 1\u20132",
      "title": "Welcome and Introductions",
      "subtitle": "Getting to know faculty mentors, batchmates, personal aspirations, expectations, achievements, and concerns.",
      "concepts": [
        {
          "id": "l-s1-mentor",
          "icon": "\ud83d\udc69\u200d\ud83c\udfeb",
          "category": "Facilitator / Mentor Introduction",
          "title": "Mentor Introduction Prompts (Classroom Reference)",
          "summary": "Key dimensions shared by faculty co-explorers and mentors during orientation.",
          "details": [
            {
              "label": "Core Prompts",
              "value": "Name, Place to which I belong (root), Educational background, Role in the college / university."
            },
            {
              "label": "Personal & Family Context",
              "value": "Family background (parents, siblings, spouse, children) and an incident or understanding that connects to volunteering as a mentor."
            },
            {
              "label": "Mentorship Commitment",
              "value": "Co-exploring alongside students and mentoring them throughout college and beyond."
            }
          ]
        },
        {
          "id": "l-s1-student-pair",
          "icon": "\ud83e\udd1d",
          "category": "Classroom Pair Activity",
          "title": "Introduction of Students (Pair Exercise)",
          "summary": "Speak to the person sitting on your left and introduce them specifically without relying on vague adjectives.",
          "details": [
            {
              "label": "Personal & Academic",
              "value": "Name, Place from where s(he) belongs (root), Department s(he) has joined, One hobby or interest."
            },
            {
              "label": "Family & Society",
              "value": "Family background (parents, siblings...) and How s(he) relates to family and society."
            },
            {
              "label": "Direction & Learning",
              "value": "Aspiration in life and Expectation from education."
            },
            {
              "label": "Guideline",
              "value": "Be specific and factual (try not to use adjectives)."
            }
          ]
        },
        {
          "id": "l-s1-bridge",
          "icon": "\ud83e\udded",
          "category": "Session Transition",
          "title": "From Introductions to Deeper Exploration",
          "summary": "Building the foundation for Session 2 by documenting batchmates, aspirations, achievements, and concerns.",
          "details": [
            {
              "label": "Next Step",
              "value": "Explore further into personal aspirations and examine concerns, fears, confusions, and questions."
            }
          ]
        }
      ],
      "assignmentIds": [
        "1.1",
        "1.2",
        "1.3",
        "1.4"
      ]
    },
    {
      "id": "session-2",
      "shortLabel": "Session 2",
      "title": "Exploring Our Aspirations and Concerns",
      "subtitle": "Examining present efforts, distinguishing basic aspirations from steps, and handling closed preferred paths.",
      "concepts": [
        {
          "id": "l-s2-effort",
          "icon": "\u2699\ufe0f",
          "category": "Pause & Think",
          "title": "Examining Our Present Effort",
          "summary": "Tracing my current efforts (CSE-CORE study, DAA, CampusPilot, gym) to see what they truly aim at.",
          "details": [
            {
              "label": "Three Questions on Effort",
              "value": "Is my effort to fulfil aspirations, to resolve concerns/confusions/questions, or for something else?"
            },
            {
              "label": "My Personal Audit",
              "value": "Currently I put effort into CSE-CORE coursework (8.3 -> 9.8 CGPA), DAA & coding projects, English speaking practice, and gym training\u2014aimed at becoming a Software Developer and feeling confident, healthy, and fulfilled."
            }
          ]
        },
        {
          "id": "l-s2-chain",
          "icon": "\ud83e\ude9c",
          "category": "Core Framework",
          "title": "Effort Progression: Steps vs. Basic Aspiration",
          "summary": "Distinguishing Present Effort (1), Becoming Something (2), Getting/Doing Something (3), and Basic Aspiration (4).",
          "details": [
            {
              "label": "Step 1 \u2014 Present Effort",
              "value": "Studying CSE-CORE subjects, practicing DAA, building CampusPilot & Java projects, improving English fluency, and working out."
            },
            {
              "label": "Step 2 \u2014 Expect to Become",
              "value": "A skilled, ethical Software Developer and confident team leader."
            },
            {
              "label": "Step 3 \u2014 Expect to Get / Do",
              "value": "Earn a respectable living, support my parents and siblings, build useful software, and live with self-respect."
            },
            {
              "label": "Step 4 \u2014 Basic Aspiration",
              "value": "Expect to BE always happy and prosperous (continuous happiness and prosperity)\u2014this is the real end goal, while Steps 1\u20133 are the means."
            },
            {
              "label": "Clarity Check",
              "value": "I never want to take steps that lead to unhappiness or deprivation; therefore my daily steps must support inner clarity and health alongside skills."
            }
          ]
        },
        {
          "id": "l-s2-clarity",
          "icon": "\ud83c\udfaf",
          "category": "Clarity of Goal",
          "title": "Life With vs. Without Clarity of Basic Aspiration",
          "summary": "Why vague goals create shifting effort and mixed results, while fixed basic aspiration brings definite direction.",
          "details": [
            {
              "label": "Without Clarity",
              "value": "Vague goals (e.g., 'aim for the sky', 'make money and have fun') cause effort direction to keep changing, uncertainty about arrival, and mixed satisfaction/dissatisfaction."
            },
            {
              "label": "With Clarity",
              "value": "(1) Basic aspiration is fixed and unchanging across human beings, (2) Right evaluation of current state, and (3) Definite direction of effort connecting current state to fulfilment."
            }
          ]
        },
        {
          "id": "l-s2-paths",
          "icon": "\ud83d\udd00",
          "category": "Pause & Think",
          "title": "Many Paths or Only One?",
          "summary": "When a favourite path closes, finding an alternate path protects happiness and keeps growth moving.",
          "details": [
            {
              "label": "Classroom Examples",
              "value": "Not getting admission abroad and studying locally; not getting the preferred branch; not getting a desired roommate."
            },
            {
              "label": "My Conclusion",
              "value": "Becoming unhappy stops progress. If one preferred route (like a specific contest round or exam mark) does not work out, adapting to an alternate path keeps my basic aspiration intact."
            }
          ]
        }
      ],
      "assignmentIds": [
        "2.1"
      ]
    },
    {
      "id": "session-3",
      "shortLabel": "Session 3",
      "title": "Basic Human Aspirations and Their Fulfilment",
      "subtitle": "Self-exploration, Natural Acceptance, priority of Right Understanding, Relationship & Physical Facility, and Harmony at 4 levels.",
      "concepts": [
        {
          "id": "l-s3-exploration",
          "icon": "\ud83d\udd0d",
          "category": "Process of Exploration",
          "title": "Self-Exploration via Natural Acceptance",
          "summary": "Treat every statement as a proposal\u2014do not assume it true or false; verify it on your own right.",
          "details": [
            {
              "label": "Verification Basis",
              "value": "Verify every proposal on the basis of your own Natural Acceptance."
            },
            {
              "label": "Internal Dialogue",
              "value": "Begins as a dialogue between facilitator and student, and becomes an internal dialogue between what you are and what you really want to be."
            }
          ]
        },
        {
          "id": "l-s3-gap",
          "icon": "\u2696\ufe0f",
          "category": "Aspiration vs. Reality",
          "title": "Aspiration vs. Current State of Being",
          "summary": "Examining the gap between wanting continuous happiness & prosperity and current day-to-day effort.",
          "details": [
            {
              "label": "Aspiration",
              "value": "Wanting to be happy, prosperous, and to have continuity of both."
            },
            {
              "label": "Check",
              "value": "Is our effort aimed at continuity of happiness and prosperity, or mainly toward earning money and accumulating physical facility?"
            }
          ]
        },
        {
          "id": "l-s3-priority",
          "icon": "\ud83d\udd3a",
          "category": "Three Requirements",
          "title": "Right Understanding, Relationship & Physical Facility",
          "summary": "Physical facility is necessary for humans but not adequate; priority order is 1 -> 2 -> 3.",
          "details": [
            {
              "label": "Animals vs. Humans",
              "value": "For animals, physical facility is necessary and largely adequate. For humans, physical facility is necessary but not adequate (e.g., clothes accumulation check)."
            },
            {
              "label": "Relationship Reality",
              "value": "Family unhappiness often stems more from lack of fulfilment in relationship (arguments, opposition) even when most time/effort goes to physical facility."
            },
            {
              "label": "Priority Order",
              "value": "1. Right Understanding (in the self) -> 2. Relationship (with human beings: trust, respect) -> 3. Physical Facility (with rest of nature). Working on higher priority makes lower priority easier."
            }
          ]
        },
        {
          "id": "l-s3-consciousness",
          "icon": "\ud83e\udde0",
          "category": "Consciousness",
          "title": "Human Consciousness vs. Animal Consciousness",
          "summary": "Living for all three priorities vs. living solely for physical facility.",
          "details": [
            {
              "label": "Human Consciousness",
              "value": "Living for Right Understanding, Relationship, and Physical Facility in priority order -> leads to Mutual Happiness and Mutual Prosperity (Desirable State)."
            },
            {
              "label": "Animal Consciousness",
              "value": "Living only for Physical Facility (missing Right Understanding and Relationship) -> leads to Unhappiness (making others unhappy) and Deprivation (exploiting/depriving others)."
            }
          ]
        },
        {
          "id": "l-s3-harmony",
          "icon": "\ud83c\udf0d",
          "category": "Definitions & Scope",
          "title": "Happiness, Prosperity & Four Levels of Harmony",
          "summary": "Holistic development through understanding and living in harmony across four levels.",
          "details": [
            {
              "label": "Happiness & Unhappiness",
              "value": "Happiness = to be in a state of Harmony. Unhappiness = to be forced to be in a state of Contradiction."
            },
            {
              "label": "Prosperity",
              "value": "The feeling of having more than required Physical Facility\u2014thinking of right utilisation and nurturing the other, not accumulation or exploitation."
            },
            {
              "label": "Four Levels of Harmony",
              "value": "1. Individual (Human Being), 2. Family, 3. Society, 4. Nature / Existence."
            }
          ]
        },
        {
          "id": "l-s3-ac-check",
          "icon": "\u2744\ufe0f",
          "category": "Thought Experiment",
          "title": "Physical Facility Check (Air Conditioner Scenarios)",
          "summary": "Examining whether an Air Conditioner can resolve unhappiness, relationship opposition, or mental contradiction.",
          "details": [
            {
              "label": "Hot Room Comfort",
              "value": "An AC resolves physical discomfort from heat, but does not by itself remove unhappiness."
            },
            {
              "label": "Opposition in Relationship",
              "value": "Sitting in an AC room with someone we oppose shows physical facility (or gifts) cannot resolve relationship friction; Right Understanding & right feeling are needed."
            },
            {
              "label": "Contradiction in Thoughts",
              "value": "Sitting alone in an AC room thinking about opposition shows physical facility cannot resolve thought contradiction; Right Understanding is required."
            }
          ]
        }
      ],
      "assignmentIds": [
        "3.1",
        "3.2"
      ]
    },
    {
      "id": "session-4",
      "shortLabel": "Session 4",
      "title": "Aspirations and Concerns at the Individual Level",
      "subtitle": "Individual pressures, root cause analysis, and understanding human being as the co-existence of Self (I) and Body.",
      "concepts": [
        {
          "id": "l-s4-inventory",
          "icon": "\ud83d\udccb",
          "category": "Individual Level",
          "title": "Individual Aspirations & Concerns Inventory",
          "summary": "Mapping personal aspirations against day-to-day student pressures and concerns.",
          "details": [
            {
              "label": "Individual Aspirations",
              "value": "To be happy, healthy, prosperous; quest for knowledge; ability to decide independently; purification & control of mind; clarity in thoughts; self-confidence."
            },
            {
              "label": "Individual Concerns",
              "value": "Stress, academic pressure, time management, time lost due to illness, entertainment, sensual desires, domination, placement pressure, negative thinking, attending classes, peer pressure, temptations, anger, depression."
            }
          ]
        },
        {
          "id": "l-s4-rootcause",
          "icon": "\ud83d\udd0e",
          "category": "Root Cause Analysis",
          "title": "Are Concerns Interlinked? The Root Issue",
          "summary": "Moving beyond piecemeal fixes (stress, anger, or time tricks) to examine the underlying root issue.",
          "details": [
            {
              "label": "Education Questions",
              "value": "Should education help us ensure right understanding as well as right skills?"
            },
            {
              "label": "Core Proposal",
              "value": "The basic root issue is 'lack of right understanding'. Without understanding the reality of human being, we cannot live with fulfilment within."
            }
          ]
        },
        {
          "id": "l-s4-self-body",
          "icon": "\ud83e\udde9",
          "category": "Co-existence Model",
          "title": "Human Being = Co-existence of Self (I) and Body",
          "summary": "Distinguishing the needs, time nature, quantity nature, fulfilment, and activities of the Self vs. the Body.",
          "details": [
            {
              "label": "Exploration Questions",
              "value": "Who makes decisions? Who enjoys food, music, movies? Who feels high, elated, low, or depressed?"
            },
            {
              "label": "Need & Time",
              "value": "Self (I): Happiness (e.g., Respect) \u2014 Continuous in time. Body: Physical Facility (e.g., Food) \u2014 Temporary in time."
            },
            {
              "label": "Quantity & Fulfilment",
              "value": "Self (I): Qualitative (feeling), fulfilled by Right Understanding & Right Feeling. Body: Quantitative (limited), fulfilled by Physio-chemical things."
            },
            {
              "label": "Activity",
              "value": "Self (I): Imagination (Desire, Thought, Expectation) \u2014 continuous. Body: Eating, Walking, etc. \u2014 temporary."
            },
            {
              "label": "Key Conclusion",
              "value": "Both types of needs must be understood and fulfilled separately; happiness cannot be fulfilled by physical facility or solely by getting feelings from others."
            }
          ]
        },
        {
          "id": "l-s4-living",
          "icon": "\ud83c\udf7d\ufe0f",
          "category": "Living Reflection",
          "title": "Food Scenarios & Universality of Respect",
          "summary": "Applying Self-and-Body clarity to eating choices, mistakes when disturbed, and unconditional respect.",
          "details": [
            {
              "label": "Food & Eating",
              "value": "Compare combinations of Body nourished/not nourished with Self happy/unhappy (forced eating, junk food, nutritious tasty food, plate pushed abruptly)."
            },
            {
              "label": "Mistakes & State Within",
              "value": "Examine whether more mistakes happen when the Self is disturbed within vs. comfortable within."
            },
            {
              "label": "Universality Check",
              "value": "Does everyone\u2014child, elder, rich, poor, sweeper, well-dressed person, fluent speaker\u2014need respect? Are human needs and the fulfilment program universal?"
            }
          ]
        }
      ],
      "assignmentIds": [
        "4.1",
        "4.2",
        "4.3"
      ]
    }
  ],
  "assignments": [
    {
      "id": "1.1",
      "sessionId": "session-1-2",
      "code": "Assignment 1.1",
      "title": "Know and Introduce Batchmates (5+ in Detail)",
      "description": "Get to know as many of your batch mates as you can and introduce at least 5 of them in detail (name, root, department, hobby/interest, family background, societal relation, aspiration, education expectation).",
      "kind": "batchmate_notes",
      "defaultCompleted": true,
      "defaultAnswer": {
        "summaryNote": "Introduced 5 CSE-CORE batchmates specifically using their roots, academic track, hobbies, family background, societal relation, career aspiration, and expectations from education.",
        "entries": [
          {
            "name": "Karthikeya Reddy",
            "details": "Root: Vijayawada, AP | Dept: CSE-CORE | Hobby: Competitive programming & cricket | Family: Parents & sister | Relation: Respects elders, helps classmates debug algorithms | Aspiration: Backend Software Engineer | Education Expectation: Command over Data Structures, Java & DAA."
          },
          {
            "name": "Sneha Lakshmi",
            "details": "Root: Hyderabad, Telangana | Dept: CSE-CORE | Hobby: UI design & public speaking | Family: Parents & younger brother | Relation: Supports open team communication | Aspiration: Frontend / Product Engineer | Education Expectation: Full-stack project & presentation experience."
          },
          {
            "name": "Pranav Sai Varma",
            "details": "Root: Visakhapatnam, AP | Dept: CSE-CORE | Hobby: Badminton & API building | Family: Parents & elder brother | Relation: Coordinates peer coding discussions | Aspiration: Cloud & Full-Stack Engineer | Education Expectation: Practical system design & deployment skills."
          },
          {
            "name": "Ananya Sharma",
            "details": "Root: Bengaluru, Karnataka | Dept: CSE-CORE | Hobby: Reading & debating | Family: Parents | Relation: Keeps lab teams organized and honest | Aspiration: Data & Software Engineer | Education Expectation: Strong DBMS & ML foundations."
          },
          {
            "name": "Rohit Kumar",
            "details": "Root: Guntur, AP | Dept: CSE-CORE | Hobby: Gym training & calisthenics | Family: Parents & younger sister | Relation: Daily fitness & coding accountability partner | Aspiration: Software Developer | Education Expectation: Problem-solving rigor & placement readiness."
          }
        ]
      }
    },
    {
      "id": "1.2",
      "sessionId": "session-1-2",
      "code": "Assignment 1.2",
      "title": "Aspirations, Family and Friends' Expectations, and Nation's Hopes",
      "description": "Make a list of your aspirations, the expectations of your family and friends, and the hopes you see the nation has from you.",
      "kind": "fields",
      "defaultCompleted": true,
      "fields": [
        {
          "key": "aspirations",
          "label": "Question 1: Make a list of your aspirations.",
          "placeholder": "List your personal, academic, career, and life aspirations..."
        },
        {
          "key": "expectations",
          "label": "Question 2: Make a list of the expectations of your family and friends.",
          "placeholder": "Describe what your family and friends expect from you..."
        },
        {
          "key": "nationalHopes",
          "label": "Question 3: What are the hopes you see the nation has from you?",
          "placeholder": "Write the hopes the nation has from you..."
        }
      ],
      "defaultAnswer": {
        "aspirations": "My aspirations include becoming a skilled software developer, achieving academic excellence, securing a good placement and becoming financially independent. I also wish to pursue higher education, possibly an MBA abroad, if it aligns with my long-term goals. Along with professional success, I want to improve my communication, leadership and decision-making skills, maintain meaningful relationships and contribute positively to society.",
        "expectations": "I believe my family expects me to complete my education successfully, build a stable career, become financially independent and lead a responsible life. They also hope that I will make good decisions and continue improving myself. My friends expect me to be supportive, trustworthy, respectful and dependable while achieving my goals.",
        "nationalHopes": "I believe the nation hopes that young people will become educated, responsible and capable citizens who contribute to its development. As a Computer Science student, I hope to use my technical knowledge, creativity and problem-solving abilities to develop useful solutions, contribute to innovation and help address real-world challenges. I also want to act responsibly towards society and my country."
      }
    },
    {
      "id": "1.3",
      "sessionId": "session-1-2",
      "code": "Assignment 1.3",
      "title": "List of Personal Achievements",
      "description": "Make a list of your achievements in your life.",
      "kind": "fields",
      "defaultCompleted": true,
      "fields": [
        {
          "key": "achievementsList",
          "label": "Key Life & Academic Achievements",
          "placeholder": "List your achievements, projects, hackathons, and leadership roles (one per line)..."
        },
        {
          "key": "takeaway",
          "label": "What These Achievements Taught Me",
          "placeholder": "Reflect on the skills and habits behind these achievements..."
        }
      ],
      "defaultAnswer": {
        "achievementsList": "1. Participated in Smart India Hackathon (SIH).\n2. My team/project was selected for Round 2.\n3. Worked on college coding projects.\n4. Contributed to a Java food-management project.\n5. Worked on CampusPilot using FastAPI and Vite.\n6. Took team-leader responsibility in college project activities.",
        "takeaway": "Consistent teamwork, taking ownership as a team leader under deadlines, and applying classroom theory to working software projects build real engineering confidence."
      }
    },
    {
      "id": "1.4",
      "sessionId": "session-1-2",
      "code": "Assignment 1.4",
      "title": "Concerns, Fears, Confusions, Questions & Resolution Efforts",
      "description": "Make a list of your concerns, fears, confusions, questions etc., identify efforts to resolve them, and organize points into the three-column Aspirations | Achievements | Concerns table.",
      "kind": "reflection_and_table",
      "defaultCompleted": true,
      "fields": [
        {
          "key": "concerns",
          "label": "Question 1: Make a list of your concerns, fears, confusions, questions, etc.",
          "placeholder": "List your current academic, skill, career, and personal management concerns..."
        },
        {
          "key": "effortsToResolve",
          "label": "Question 2: What efforts can you make to resolve your concerns, confusions and questions?",
          "placeholder": "Describe concrete actions and habits to resolve your concerns and confusions..."
        },
        {
          "key": "fears",
          "label": "My Fears (Additional Reflection)",
          "placeholder": "Note fears honestly so you can address them calmly..."
        },
        {
          "key": "confusions",
          "label": "My Confusions (Additional Reflection)",
          "placeholder": "Note areas where you are seeking clarity..."
        },
        {
          "key": "questions",
          "label": "My Questions (Additional Reflection)",
          "placeholder": "List questions you want to explore during the sessions..."
        }
      ],
      "columns": [
        "Aspirations",
        "Achievements",
        "Concerns"
      ],
      "defaultAnswer": {
        "concerns": "My major concerns are whether I will achieve my academic goals and maintain a good CGPA, develop the technical skills required to become a successful software developer, and secure a good placement. I also want to improve my communication skills, English fluency and confidence. Managing academics, personal development and other responsibilities effectively is another concern. I sometimes feel uncertain about making the right decisions regarding my higher education and future career.",
        "effortsToResolve": "I can address these concerns by understanding their causes and taking consistent action instead of simply worrying about them. I will follow a realistic study schedule, strengthen my programming and technical knowledge, practise communication, participate in meaningful projects and internships, and seek guidance whenever necessary. I will also review my progress regularly and improve my approach wherever required. I believe that taking small, consistent steps will help me overcome confusion and become more confident.",
        "fears": "Falling short of the 9.8 CGPA target if an exam goes unexpectedly; blanking out on hard DAA problems in interviews; hesitating while speaking English in front of interviewers.",
        "confusions": "Balancing deep DSA/DAA problem-solving vs. building full-stack frameworks (FastAPI, Vite, Java); choosing the right specialization track; structuring daily energy between gym and academics.",
        "questions": "How do top engineers build intuition in DAA under time pressure? What makes student projects like CampusPilot stand out to recruiters? How can I build fluent executive English speaking habits?",
        "rows": [
          {
            "col1": "Become a professional Software Developer.",
            "col2": "SIH participation & Round 2 selection.",
            "col3": "Preparing for software developer placements."
          },
          {
            "col1": "Raise CGPA from 8.3 to 9.8.",
            "col2": "Strong CSE-CORE engineering project work.",
            "col3": "Improving academic performance."
          },
          {
            "col1": "Improve programming & problem-solving skills.",
            "col2": "CampusPilot (FastAPI/Vite) & Java food-management project.",
            "col3": "Becoming stronger in programming, especially DAA."
          },
          {
            "col1": "Improve English fluency & leadership.",
            "col2": "Took team-leader responsibility in college projects.",
            "col3": "Improving English-speaking confidence."
          },
          {
            "col1": "Build a strong, healthy physique through gym & fitness.",
            "col2": "Sustained regular fitness and project balance.",
            "col3": "Managing college, projects, gym and personal development."
          }
        ]
      }
    },
    {
      "id": "2.1",
      "sessionId": "session-2",
      "code": "Assignment 2.1",
      "title": "Effort for a Fulfilling Life: Basic Aspiration, Happiness & Alternate Paths",
      "description": "Explore your basic aspiration (happiness and prosperity), check whether your steps align with happiness or unhappiness, define what a fulfilling life means to you, and reflect on handling closed paths.",
      "kind": "fields",
      "defaultCompleted": true,
      "fields": [
        {
          "key": "basicAspiration",
          "label": "Understanding My Basic Aspiration \u2014 Question 1: What is your basic aspiration?",
          "placeholder": "State your basic aspiration and how academic/career goals support it..."
        },
        {
          "key": "happyOrUnhappy",
          "label": "Understanding My Basic Aspiration \u2014 Question 2: What is your basic aspiration: Happy or Unhappy?",
          "placeholder": "Reflect on happiness vs. overthinking or comparison..."
        },
        {
          "key": "unhappySteps",
          "label": "Understanding My Basic Aspiration \u2014 Question 3: Find out if you take any steps that lead to being unhappy or deprived.",
          "placeholder": "Identify habits or actions that lead to dissatisfaction..."
        },
        {
          "key": "alignedSteps",
          "label": "Understanding My Basic Aspiration \u2014 Question 4: For the fulfilment of your basic aspiration, is it essential to choose steps that lead to your basic aspiration?",
          "placeholder": "Explain why your actions and choices should align with your basic aspiration..."
        },
        {
          "key": "fulfillingLife",
          "label": "Fulfilling Life \u2014 Question 1: What does a fulfilling life mean to you, and how can you work towards it?",
          "placeholder": "Describe what a fulfilling life means to you and how to work toward it..."
        },
        {
          "key": "prosperityPerspective",
          "label": "Perspective on Prosperity",
          "placeholder": "What is your understanding of prosperity?"
        },
        {
          "key": "closedPathIncident",
          "label": "Incident Where Favourite Path Was Closed & Reflection",
          "placeholder": "Describe one situation where your preferred path was unavailable, how you reacted, and what alternate path you see..."
        },
        {
          "key": "takeaways",
          "label": "Key Conclusions / Takeaways from Session 2",
          "placeholder": "Summarize your main conclusions..."
        }
      ],
      "defaultAnswer": {
        "basicAspiration": "My basic aspiration is to be happy and prosperous. I want to lead a meaningful life in which I experience happiness, maintain good relationships, continue learning and have sufficient physical facilities to fulfil my needs. I believe that professional and academic achievements are important, but they should also contribute to overall well-being.",
        "happyOrUnhappy": "My natural aspiration is to be happy, not unhappy. I want to experience lasting happiness rather than temporary satisfaction. However, I sometimes allow overthinking, comparison with others and excessive worry about results to affect my happiness. Recognising this helps me understand the difference between what I genuinely aspire for and how I sometimes respond to situations.",
        "unhappySteps": "Yes, sometimes I take actions that contribute to my own unhappiness. Comparing my progress with others, postponing important tasks, worrying excessively about outcomes and placing unnecessary pressure on myself can make me dissatisfied. These habits affect my productivity and peace of mind. I need to recognise them and replace them with consistent effort, realistic expectations and a better understanding of my priorities.",
        "alignedSteps": "Yes. If my basic aspiration is to be happy and prosperous, my actions and decisions should support that aspiration. Choosing actions that create unnecessary stress, dissatisfaction or conflict would take me away from what I actually want. Therefore, I should develop the right understanding, maintain healthy relationships, fulfil my responsibilities and work consistently towards my goals. My choices should be aligned with my basic aspiration.",
        "fulfillingLife": "To me, a fulfilling life is not limited to academic success, money or professional achievements. It also includes happiness, good relationships, personal growth, responsibility and a sense of purpose. I can work towards such a life by understanding my priorities, making thoughtful decisions, developing my knowledge and abilities, respecting others and maintaining a balance between my personal and professional responsibilities. I want my achievements to contribute not only to my own growth but also to the well-being of others.",
        "prosperityPerspective": "Prosperity is not merely chasing a higher salary package or accumulating gadgets; it is the feeling of having more than the physical facilities required for my body and family, and using those resources responsibly without comparison or deprivation.",
        "closedPathIncident": "When aiming for top outcomes in competitive academic and hackathon preparations, I noticed that treating a single preferred route (such as mastering a tough DAA topic or clearing every stage on the very first attempt) as the only path creates stress whenever a hurdle shows up. Stepping back showed that if one route closes or slows down, finding an alternate path\u2014breaking problems into smaller milestones, practicing consistently with peers, and protecting my daily routine\u2014keeps both my happiness and long-term Software Developer goal moving forward.",
        "takeaways": "1. Basic aspiration (continuous happiness and prosperity) is fixed and distinct from career roles or marks.\n2. Clarity of basic aspiration prevents shifting effort and mixed dissatisfaction.\n3. When one preferred path is unavailable, switching to an alternate path keeps motivation steady."
      }
    },
    {
      "id": "3.1",
      "sessionId": "session-3",
      "code": "Assignment 3.1",
      "title": "Three Requirements Classification & Daily Time/Effort Audit",
      "description": "Classify your aspirations and concerns under Right Understanding, Relationship, and Physical Facility; estimate daily time/effort across all three areas; and record conclusions.",
      "kind": "assignment_3_1",
      "defaultCompleted": true,
      "defaultAnswer": {
        "items": [
          {
            "item": "Become a Software Developer (placements)",
            "rightUnderstanding": "Clarity on career goals & problem-solving approach",
            "relationship": "Guidance from faculty mentors & honest peer teamwork",
            "physicalFacility": "Laptop, internet, study materials, salary stability"
          },
          {
            "item": "Raise CGPA (8.3 -> 9.8) & master DAA",
            "rightUnderstanding": "Focus, conceptual clarity & disciplined revision",
            "relationship": "Collaborative study circle & doubt clarification",
            "physicalFacility": "Books, desk setup & quiet study space"
          },
          {
            "item": "Improve English fluency & leadership",
            "rightUnderstanding": "Self-confidence & clarity of thought before speaking",
            "relationship": "Supportive friends, team trust & respectful listening",
            "physicalFacility": "Communication resources & presentation space"
          },
          {
            "item": "Build healthy physique (gym & fitness)",
            "rightUnderstanding": "Understanding bodily nutrition, rest & consistency",
            "relationship": "Accountability with gym buddy & family support",
            "physicalFacility": "Gym equipment & nutritious food"
          }
        ],
        "timeLogs": [
          {
            "activity": "Classes & academic coursework",
            "totalHours": "7",
            "rightUnderstandingHours": "2",
            "relationshipHours": "1",
            "physicalFacilityHours": "4"
          },
          {
            "activity": "Coding, DAA & software projects",
            "totalHours": "4",
            "rightUnderstandingHours": "1.5",
            "relationshipHours": "0.5",
            "physicalFacilityHours": "2"
          },
          {
            "activity": "Gym, fitness & meals",
            "totalHours": "3",
            "rightUnderstandingHours": "0.5",
            "relationshipHours": "0.5",
            "physicalFacilityHours": "2"
          },
          {
            "activity": "Family, friends & communication",
            "totalHours": "2",
            "rightUnderstandingHours": "0.5",
            "relationshipHours": "1.5",
            "physicalFacilityHours": "0"
          },
          {
            "activity": "Sleep & personal routine",
            "totalHours": "8",
            "rightUnderstandingHours": "0",
            "relationshipHours": "0",
            "physicalFacilityHours": "8"
          }
        ],
        "conclusions": "1. For fulfilling every aspiration or resolving any concern (placements, 9.8 CGPA, DAA mastery, English confidence), Right Understanding and Relationship are always required; Physical Facility is necessary for the body and tools, but cannot by itself create peace of mind or resolve stress.\n2. Most of my daily 24 hours are currently invested in physical/skill execution and bodily routine (16 hrs) compared to Right Understanding (4.5 hrs) and Relationship (3.5 hrs). Prioritizing Right Understanding first makes relationships and technical work much smoother."
      }
    },
    {
      "id": "3.2",
      "sessionId": "session-3",
      "code": "Assignment 3.2",
      "title": "Four-Level Classification of Aspirations & Concerns",
      "description": "Classify your list of aspirations and concerns across the four levels: Individual, Family, Society, and Nature.",
      "kind": "fields",
      "defaultCompleted": true,
      "fields": [
        {
          "key": "aspIndividual",
          "label": "Aspirations \u2014 1. Individual Level (e.g., happy within, healthy)",
          "placeholder": "List individual-level aspirations..."
        },
        {
          "key": "aspFamily",
          "label": "Aspirations \u2014 2. Family Level (e.g., harmony & assurance with family)",
          "placeholder": "List family-level aspirations..."
        },
        {
          "key": "aspSociety",
          "label": "Aspirations \u2014 3. Society Level (e.g., good job, meaningful contribution)",
          "placeholder": "List society-level aspirations..."
        },
        {
          "key": "aspNature",
          "label": "Aspirations \u2014 4. Nature Level (e.g., clean air, natural resources)",
          "placeholder": "List nature-level aspirations..."
        },
        {
          "key": "conIndividual",
          "label": "Concerns \u2014 1. Individual Level (e.g., stress, peer pressure, time management)",
          "placeholder": "List individual-level concerns..."
        },
        {
          "key": "conFamily",
          "label": "Concerns \u2014 2. Family Level (e.g., meeting expectations, communication)",
          "placeholder": "List family-level concerns..."
        },
        {
          "key": "conSociety",
          "label": "Concerns \u2014 3. Society Level (e.g., competition, fairness, employment)",
          "placeholder": "List society-level concerns..."
        },
        {
          "key": "conNature",
          "label": "Concerns \u2014 4. Nature Level (e.g., pollution, resource conservation)",
          "placeholder": "List nature-level concerns..."
        }
      ],
      "defaultAnswer": {
        "aspIndividual": "Be happy and calm within; maintain a strong, healthy physique through gym & fitness; raise CGPA from 8.3 to 9.8; become strong in DAA, coding, English fluency, leadership, and independent decision-making.",
        "aspFamily": "Live with mutual trust, warmth, and open communication with my parents and siblings in Andhra Pradesh, and assure them through responsible conduct and career readiness.",
        "aspSociety": "Become a professional Software Developer; collaborate ethically as a team leader on useful projects (like CampusPilot and SIH initiatives); contribute positively to society and the tech community.",
        "aspNature": "Live in a clean, sustainable natural environment with responsible use of food, water, electricity, and computing resources.",
        "conIndividual": "Academic pressure toward 9.8 CGPA; mastering DAA and algorithmic problem solving; placement anxiety; hesitation while speaking English; balancing college, coding projects, gym, and rest.",
        "conFamily": "Worry about falling short of parents' trust or missing quality communication with family during demanding college schedules.",
        "conSociety": "Intense placement competition, peer pressure and comparison, and ensuring fairness and cooperation instead of rivalry in group environments.",
        "conNature": "Food wastage in hostels/canteens (which motivated contributing to a Java food-management project), excessive plastic/electronic waste, and environmental pollution."
      }
    },
    {
      "id": "4.1",
      "sessionId": "session-4",
      "code": "Assignment 4.1",
      "title": "Needs of Self and Body: Continuous vs. Temporary",
      "description": "Make a list of your needs and classify each as continuous (required continuously, like respect) or temporary (required from time to time, like food).",
      "kind": "needs_table",
      "defaultCompleted": true,
      "defaultAnswer": {
        "rows": [
          {
            "need": "Respect & Self-Confidence",
            "belongsTo": "Self (I)",
            "timeType": "Continuous",
            "notes": "Fulfilled by right understanding & right feeling within"
          },
          {
            "need": "Happiness & Peace of Mind",
            "belongsTo": "Self (I)",
            "timeType": "Continuous",
            "notes": "State of inner harmony; cannot be bought with objects"
          },
          {
            "need": "Trust & Affection in Family/Friends",
            "belongsTo": "Self (I)",
            "timeType": "Continuous",
            "notes": "Right understanding and feeling in relationship"
          },
          {
            "need": "Knowledge & Clarity (DAA / Engineering)",
            "belongsTo": "Self (I)",
            "timeType": "Continuous",
            "notes": "Continuous quest for understanding and right decisions"
          },
          {
            "need": "Nutritious Food & Water",
            "belongsTo": "Body",
            "timeType": "Temporary",
            "notes": "Physio-chemical need required in limited quantity from time to time"
          },
          {
            "need": "Clothes, Shelter & Sleep/Rest",
            "belongsTo": "Body",
            "timeType": "Temporary",
            "notes": "Physical protection and recovery for the Body"
          },
          {
            "need": "Gym Equipment & Laptop",
            "belongsTo": "Body",
            "timeType": "Temporary",
            "notes": "Physical instruments needed in limited, purposeful measure"
          }
        ],
        "conclusion": "Human being is the co-existence of Self (I) and Body. Needs of the Self (respect, happiness, trust, clarity) are qualitative and continuous in time, fulfilled only by right understanding and right feeling. Needs of the Body (food, clothes, rest, gym equipment, laptop) are quantitative, limited, and temporary, fulfilled by physio-chemical things. Both must be understood and fulfilled separately."
      }
    },
    {
      "id": "4.2",
      "sessionId": "session-4",
      "code": "Assignment 4.2",
      "title": "Attention From Others vs. Continuous Happiness",
      "description": "If you feel happy when someone pays attention to how you look, your clothes, your way of speaking etc., find out if you can get continuous happiness from the attention of others.",
      "kind": "fields",
      "defaultCompleted": true,
      "fields": [
        {
          "key": "observations",
          "label": "Observations When Receiving Attention for Looks, Clothes or Speech",
          "placeholder": "Describe how long the happiness lasts and what happens when attention stops or criticism occurs..."
        },
        {
          "key": "dependenceAnalysis",
          "label": "Is Happiness Dependent on Others' Attention Continuous?",
          "placeholder": "Analyze whether external approval gives lasting harmony within..."
        },
        {
          "key": "conclusion",
          "label": "Conclusion",
          "placeholder": "State your final conclusion from this reflection..."
        }
      ],
      "defaultAnswer": {
        "observations": "When people compliment my fitness, clothes, or speaking style, I feel a brief sense of excitement. However, that feeling fades quickly as soon as the moment passes, someone ignores me, or someone criticizes a small flaw.",
        "dependenceAnalysis": "No\u2014happiness gained from others' attention is temporary and conditional because other people's reactions constantly change and are outside my control. Depending on external attention creates anxiety and comparison instead of stability.",
        "conclusion": "Attention to appearance, clothes, and speaking style cannot give continuous happiness. Good dressing and clear English communication are valuable practical skills for interviews and teamwork, but continuous happiness comes only from right understanding, genuine competence, and inner harmony."
      }
    },
    {
      "id": "4.3",
      "sessionId": "session-4",
      "code": "Assignment 4.3",
      "title": "Favourite Sweet / Sensation Experiment",
      "description": "Take a large quantity of your favourite sweet (or another sensation considered a source of happiness), experience it step by step while observing how you feel, and record your conclusion.",
      "kind": "fields",
      "defaultCompleted": true,
      "fields": [
        {
          "key": "chosenItem",
          "label": "Sweet or Sensation Chosen for Experiment",
          "placeholder": "e.g., Favourite sweet (Gulab Jamun / Laddu) or listening to a favourite song on repeat..."
        },
        {
          "key": "initialStage",
          "label": "Stage 1 \u2014 Initial Pieces / Beginning (How Did You Feel?)",
          "placeholder": "Record feelings during the first 1\u20132 portions (necessary + tasty)..."
        },
        {
          "key": "middleStage",
          "label": "Stage 2 \u2014 Continuing Beyond Need",
          "placeholder": "Record observations as quantity increases (tasty but no longer necessary)..."
        },
        {
          "key": "excessStage",
          "label": "Stage 3 \u2014 Large / Excess Quantity",
          "placeholder": "Record physical and mental reaction when forced/excessive (unnecessary & uncomfortable)..."
        },
        {
          "key": "conclusion",
          "label": "Experiment Conclusion on Continuous Happiness",
          "placeholder": "Conclude whether physical sensation from food/objects can provide continuous happiness..."
        }
      ],
      "defaultAnswer": {
        "chosenItem": "Favourite sweet \u2014 Gulab Jamun (10+ pieces taken step by step)",
        "initialStage": "Pieces 1\u20132: Pleasant taste and satisfying energy; the Body welcomes it because it is in limited quantity and feels both necessary and enjoyable.",
        "middleStage": "Pieces 3\u20135: The taste is still sweet, yet hunger is already satisfied; eating further no longer feels necessary for the Body and excitement begins to drop.",
        "excessStage": "Pieces 6+: Continuing further turns the same favourite sweet into heaviness, nausea, and physical discomfort\u2014forcing more produces irritation rather than happiness.",
        "conclusion": "Physical sensation from eating food gives only temporary pleasure while the Body needs it in limited quantity, and becomes uncomfortable in excess. Therefore, continuous happiness cannot come from sensory indulgence or physical objects; it requires right understanding and right feeling in the Self."
      }
    }
  ]
};
