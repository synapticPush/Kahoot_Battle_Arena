import type { CreateQuizInput, Question } from '@ps04/contracts';

export type TemplateCategory =
  | 'Web & Engineering'
  | 'Algorithms & Logic'
  | 'Cloud & DevOps'
  | 'General Knowledge'
  | 'Science & History';

export interface StarterQuizTemplate {
  id: string;
  title: string;
  description: string;
  subject: string;
  category: TemplateCategory;
  difficultyTag: 'Beginner' | 'Intermediate' | 'Mixed' | 'Fast-Paced';
  accentColor: string;
  icon: string;
  estimatedMinutes: number;
  questions: Question[];
}

export const STARTER_TEMPLATE_CATEGORIES: ReadonlyArray<'All' | TemplateCategory> = [
  'All',
  'Web & Engineering',
  'Algorithms & Logic',
  'Cloud & DevOps',
  'General Knowledge',
  'Science & History',
];

function mcq(
  id: string,
  order: number,
  text: string,
  options: Array<[string, boolean]>,
  timeLimitSec = 20,
  multiplier: 1 | 2 = 1,
): Question {
  return {
    id,
    type: 'MCQ',
    text,
    imageUrl: '',
    options: options.map(([optText, isCorrect], idx) => ({
      id: `${id}_o${idx}`,
      text: optText,
      isCorrect,
    })),
    acceptedAnswers: [],
    timeLimitSec,
    multiplier,
    order,
  };
}

function tf(
  id: string,
  order: number,
  text: string,
  answerIsTrue: boolean,
  timeLimitSec = 15,
  multiplier: 1 | 2 = 1,
): Question {
  return {
    id,
    type: 'TRUE_FALSE',
    text,
    imageUrl: '',
    options: [
      { id: `${id}_t`, text: 'True', isCorrect: answerIsTrue },
      { id: `${id}_f`, text: 'False', isCorrect: !answerIsTrue },
    ],
    acceptedAnswers: [],
    timeLimitSec,
    multiplier,
    order,
  };
}

function multi(
  id: string,
  order: number,
  text: string,
  options: Array<[string, boolean]>,
  timeLimitSec = 25,
  multiplier: 1 | 2 = 1,
): Question {
  return {
    id,
    type: 'MULTI_SELECT',
    text,
    imageUrl: '',
    options: options.map(([optText, isCorrect], idx) => ({
      id: `${id}_o${idx}`,
      text: optText,
      isCorrect,
    })),
    acceptedAnswers: [],
    timeLimitSec,
    multiplier,
    order,
  };
}

function typed(
  id: string,
  order: number,
  text: string,
  acceptedAnswers: string[],
  timeLimitSec = 25,
  multiplier: 1 | 2 = 1,
): Question {
  return {
    id,
    type: 'TYPED_ANSWER',
    text,
    imageUrl: '',
    options: [],
    acceptedAnswers,
    timeLimitSec,
    multiplier,
    order,
  };
}

export const STARTER_TEMPLATES: readonly StarterQuizTemplate[] = [
  {
    id: 'tpl-fullstack-web',
    title: 'Full-Stack Web Dev',
    description:
      'REST semantics, React rendering, HTTP caching, browser security, and SQL/NoSQL fundamentals.',
    subject: 'Web Development',
    category: 'Web & Engineering',
    difficultyTag: 'Intermediate',
    accentColor: '#e21b3c',
    icon: '🌐',
    estimatedMinutes: 4,
    questions: [
      mcq(
        'fs_q1',
        0,
        'Which HTTP status code specifically indicates that a new resource was created?',
        [
          ['201 Created', true],
          ['200 OK', false],
          ['204 No Content', false],
          ['302 Found', false],
        ],
        20,
      ),
      tf(
        'fs_q2',
        1,
        'Setting the HttpOnly flag on a session cookie prevents client-side JavaScript from reading it via document.cookie.',
        true,
        15,
      ),
      multi(
        'fs_q3',
        2,
        'Select all HTTP methods that are considered idempotent according to RFC 9110.',
        [
          ['GET', true],
          ['PUT', true],
          ['DELETE', true],
          ['POST', false],
        ],
        25,
      ),
      typed(
        'fs_q4',
        3,
        'What HTTP status code means "Too Many Requests" when a rate limiter rejects a burst?',
        ['429'],
        20,
      ),
      mcq(
        'fs_q5',
        4,
        'In React, which hook lets you defer downloading a heavy route component until it renders?',
        [
          ['React.lazy', true],
          ['useReducer', false],
          ['useLayoutEffect', false],
          ['useImperativeHandle', false],
        ],
        20,
      ),
      mcq(
        'fs_q6',
        5,
        'Which response header tells browsers which cross-origin domains may read an API response?',
        [
          ['Access-Control-Allow-Origin', true],
          ['Content-Disposition', false],
          ['X-Request-Id', false],
          ['Cache-Control', false],
        ],
        25,
        2,
      ),
    ],
  },
  {
    id: 'tpl-dsa-sprint',
    title: 'Data Structures & Algorithms',
    description:
      'Asymptotic complexity, trees, graphs, hash maps, and core problem-solving patterns.',
    subject: 'Computer Science',
    category: 'Algorithms & Logic',
    difficultyTag: 'Intermediate',
    accentColor: '#1368ce',
    icon: '🧠',
    estimatedMinutes: 5,
    questions: [
      mcq(
        'dsa_q1',
        0,
        'What is the worst-case time complexity of binary search on a sorted array of n elements?',
        [
          ['O(log n)', true],
          ['O(n)', false],
          ['O(n log n)', false],
          ['O(1)', false],
        ],
        20,
      ),
      mcq(
        'dsa_q2',
        1,
        'Which data structure naturally drives Breadth-First Search (BFS) traversal?',
        [
          ['Queue', true],
          ['Stack', false],
          ['Min-Heap', false],
          ['Disjoint Set', false],
        ],
        15,
      ),
      multi(
        'dsa_q3',
        2,
        'Select all sorting algorithms with O(n log n) worst-case time complexity.',
        [
          ['Merge Sort', true],
          ['Heap Sort', true],
          ['Quick Sort', false],
          ['Insertion Sort', false],
        ],
        25,
      ),
      tf(
        'dsa_q4',
        3,
        'An inorder traversal of a valid Binary Search Tree always visits keys in non-decreasing sorted order.',
        true,
        15,
      ),
      typed(
        'dsa_q5',
        4,
        'Name the technique that caches subproblem results in a table to avoid recomputation (two words).',
        ['dynamic programming', 'memoization'],
        25,
      ),
      mcq(
        'dsa_q6',
        5,
        'What is the average-case lookup time complexity for a well-sized hash table?',
        [
          ['O(1)', true],
          ['O(log n)', false],
          ['O(n)', false],
          ['O(n^2)', false],
        ],
        20,
        2,
      ),
    ],
  },
  {
    id: 'tpl-cloud-devops',
    title: 'Cloud & DevOps',
    description:
      'Containers, reverse proxies, CI/CD pipelines, readiness probes, and stateless deployments.',
    subject: 'Cloud & Infrastructure',
    category: 'Cloud & DevOps',
    difficultyTag: 'Intermediate',
    accentColor: '#7c3aed',
    icon: '☁️',
    estimatedMinutes: 4,
    questions: [
      mcq(
        'cld_q1',
        0,
        'Why should load-balanced Express apps enable trust proxy when running behind Render or Nginx?',
        [
          ['To read real client IP and HTTPS protocol from X-Forwarded-* headers', true],
          ['To compress static CSS automatically', false],
          ['To bypass TLS certificate validation', false],
          ['To store sessions in browser localStorage', false],
        ],
        25,
      ),
      multi(
        'cld_q2',
        1,
        'Select all practices that improve Docker image build speed and security.',
        [
          ['Multi-stage builds', true],
          ['Adding a .dockerignore file', true],
          ['Running as a non-root user', true],
          ['Embedding .env secrets inside layers', false],
        ],
        25,
      ),
      tf(
        'cld_q3',
        2,
        'A readiness probe returning 503 tells an orchestrator not to send live traffic until dependencies recover.',
        true,
        15,
      ),
      typed(
        'cld_q4',
        3,
        'What HTTP status code family (e.g., 200) must a Render healthCheckPath return for a deploy to pass?',
        ['200', '2xx'],
        20,
      ),
      mcq(
        'cld_q5',
        4,
        'Which DNS record maps a custom subdomain directly to another hostname like quizpulse.vercel.app?',
        [
          ['CNAME', true],
          ['MX', false],
          ['TXT', false],
          ['PTR', false],
        ],
        20,
        2,
      ),
    ],
  },
  {
    id: 'tpl-world-geography',
    title: 'World Geography',
    description: 'Capitals, mountain ranges, oceans, landmarks, and continents around the globe.',
    subject: 'Geography',
    category: 'General Knowledge',
    difficultyTag: 'Mixed',
    accentColor: '#26890c',
    icon: '🗺️',
    estimatedMinutes: 4,
    questions: [
      mcq(
        'geo_q1',
        0,
        'Which city is the capital of Australia?',
        [
          ['Canberra', true],
          ['Sydney', false],
          ['Melbourne', false],
          ['Perth', false],
        ],
        15,
      ),
      multi(
        'geo_q2',
        1,
        'Select all countries through which the Equator passes.',
        [
          ['Ecuador', true],
          ['Kenya', true],
          ['Indonesia', true],
          ['Japan', false],
        ],
        25,
      ),
      tf(
        'geo_q3',
        2,
        'Mount Everest lies in the Himalayas along the border of Nepal and China.',
        true,
        15,
      ),
      typed(
        'geo_q4',
        3,
        'Which ocean is the deepest and largest on Earth?',
        ['pacific', 'pacific ocean'],
        20,
      ),
      mcq(
        'geo_q5',
        4,
        'Which river flows directly through Cairo?',
        [
          ['Nile', true],
          ['Amazon', false],
          ['Danube', false],
          ['Mekong', false],
        ],
        20,
        2,
      ),
    ],
  },
  {
    id: 'tpl-science-space',
    title: 'Science & Space',
    description:
      'Astrophysics, biology, chemistry, planetary exploration, and fundamental physics laws.',
    subject: 'Science',
    category: 'Science & History',
    difficultyTag: 'Mixed',
    accentColor: '#0891b2',
    icon: '🚀',
    estimatedMinutes: 4,
    questions: [
      mcq(
        'sci_q1',
        0,
        'Which cellular organelle converts light energy into chemical energy during photosynthesis?',
        [
          ['Chloroplast', true],
          ['Mitochondrion', false],
          ['Ribosome', false],
          ['Lysosome', false],
        ],
        20,
      ),
      tf('sci_q2', 1, 'Light travels faster in a vacuum than sound travels through air.', true, 12),
      multi(
        'sci_q3',
        2,
        'Select all noble gases on the periodic table.',
        [
          ['Helium', true],
          ['Neon', true],
          ['Argon', true],
          ['Nitrogen', false],
        ],
        25,
      ),
      typed('sci_q4', 3, 'What is the chemical symbol for Gold?', ['Au'], 15),
      mcq(
        'sci_q5',
        4,
        'Which planet in our solar system has the largest ring system visible from Earth telescopes?',
        [
          ['Saturn', true],
          ['Mars', false],
          ['Mercury', false],
          ['Venus', false],
        ],
        15,
      ),
      mcq(
        'sci_q6',
        5,
        'What force keeps planets orbiting around the Sun?',
        [
          ['Gravity', true],
          ['Magnetism', false],
          ['Friction', false],
          ['Nuclear strong force', false],
        ],
        15,
        2,
      ),
    ],
  },
  {
    id: 'tpl-rapid-tf-blitz',
    title: 'Rapid True/False Blitz',
    description:
      'High-speed 12-second arcade round built for warmups, icebreakers, and quick reflexes.',
    subject: 'Mixed Trivia',
    category: 'General Knowledge',
    difficultyTag: 'Fast-Paced',
    accentColor: '#d89e00',
    icon: '⚡',
    estimatedMinutes: 2,
    questions: [
      tf('tfb_q1', 0, 'A standard IPv4 address consists of 32 bits.', true, 12),
      tf(
        'tfb_q2',
        1,
        'Bananas grow on true hardwood trees rather than giant herbaceous plants.',
        false,
        12,
      ),
      tf('tfb_q3', 2, 'Water boils at 100°C at standard sea-level atmospheric pressure.', true, 10),
      tf(
        'tfb_q4',
        3,
        'JSON supports trailing commas after the last property in an object.',
        false,
        12,
      ),
      tf('tfb_q5', 4, 'An octagon has eight sides.', true, 10),
      tf(
        'tfb_q6',
        5,
        'WebSockets use the wss:// scheme over encrypted TLS connections.',
        true,
        12,
        2,
      ),
    ],
  },
  {
    id: 'tpl-logic-aptitude',
    title: 'Logic & Aptitude',
    description:
      'Number sequences, deductive reasoning, mental math, combinatorics, and pattern spotting.',
    subject: 'Aptitude',
    category: 'Algorithms & Logic',
    difficultyTag: 'Mixed',
    accentColor: '#db2777',
    icon: '🎯',
    estimatedMinutes: 4,
    questions: [
      typed(
        'log_q1',
        0,
        'What is the next number in the Fibonacci-style sequence: 2, 3, 5, 8, 13, ...?',
        ['21'],
        20,
      ),
      mcq(
        'log_q2',
        1,
        'If all Bloops are Razzies and all Razzies are Lazzies, which statement must be true?',
        [
          ['All Bloops are Lazzies', true],
          ['All Lazzies are Bloops', false],
          ['No Bloops are Lazzies', false],
          ['Some Razzies are not Lazzies', false],
        ],
        25,
      ),
      multi(
        'log_q3',
        2,
        'Select all prime numbers from the list below.',
        [
          ['11', true],
          ['29', true],
          ['37', true],
          ['51', false],
        ],
        25,
      ),
      tf(
        'log_q4',
        3,
        'If a fair 6-sided die is rolled once, the probability of rolling an even number is 50%.',
        true,
        15,
      ),
      mcq(
        'log_q5',
        4,
        'A train travels at 90 km/h. How many kilometers does it cover in 40 minutes?',
        [
          ['60 km', true],
          ['45 km', false],
          ['50 km', false],
          ['75 km', false],
        ],
        25,
        2,
      ),
    ],
  },
  {
    id: 'tpl-tech-history',
    title: 'Tech History',
    description:
      'Milestones of computing, pioneers of the World Wide Web, operating systems, and hardware.',
    subject: 'Computing History',
    category: 'Science & History',
    difficultyTag: 'Beginner',
    accentColor: '#ea580c',
    icon: '🕹️',
    estimatedMinutes: 4,
    questions: [
      typed(
        'his_q1',
        0,
        'Who invented the World Wide Web in 1989 while working at CERN?',
        ['Tim Berners-Lee', 'Berners-Lee'],
        25,
      ),
      mcq(
        'his_q2',
        1,
        'Which mathematician wrote the first algorithm intended for Charles Babbage’s Analytical Engine?',
        [
          ['Ada Lovelace', true],
          ['Grace Hopper', false],
          ['Alan Turing', false],
          ['John von Neumann', false],
        ],
        20,
      ),
      multi(
        'his_q3',
        2,
        'Select all programming languages created before 1975.',
        [
          ['FORTRAN', true],
          ['COBOL', true],
          ['C', true],
          ['TypeScript', false],
        ],
        25,
      ),
      tf('his_q4', 3, 'The Unix epoch starts at midnight UTC on January 1, 1970.', true, 15),
      mcq(
        'his_q5',
        4,
        'In 1995, Netscape introduced which language to bring interactivity to web pages?',
        [
          ['JavaScript', true],
          ['Python', false],
          ['Ruby', false],
          ['Go', false],
        ],
        20,
        2,
      ),
    ],
  },
];

export interface TemplateFilterOptions {
  search?: string;
  category?: 'All' | TemplateCategory;
}

export function filterStarterTemplates(
  templates: readonly StarterQuizTemplate[],
  options: TemplateFilterOptions,
): StarterQuizTemplate[] {
  const normalizedSearch = (options.search ?? '').trim().toLowerCase();
  const category = options.category ?? 'All';

  return templates.filter((tpl) => {
    if (category !== 'All' && tpl.category !== category) {
      return false;
    }
    if (!normalizedSearch) {
      return true;
    }
    const questionPrompts = tpl.questions.map((q) => q.text).join(' ');
    const haystack =
      `${tpl.title} ${tpl.description} ${tpl.subject} ${tpl.category} ${questionPrompts}`.toLowerCase();
    return haystack.includes(normalizedSearch);
  });
}

export function toCreateQuizPayload(template: StarterQuizTemplate): CreateQuizInput {
  return {
    title: template.title,
    description: template.description,
    subject: template.subject,
    visibility: 'PRIVATE',
    questions: template.questions.map((q, index) => ({
      ...q,
      options: q.options.map((o) => ({ ...o })),
      acceptedAnswers: [...q.acceptedAnswers],
      order: index,
    })),
  };
}
