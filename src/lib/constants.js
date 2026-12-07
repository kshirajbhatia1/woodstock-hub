'use strict';

// Labels and fixed lists shared by routes and templates.

const HUBS = {
  general: { label: 'Department news', short: 'News', path: '/blog' },
  thought: { label: 'Thought Leadership', short: 'Thought Leadership', path: '/thought-leadership' },
  service: { label: 'Service Hub', short: 'Service', path: '/service-hub' },
  innovation: { label: 'Innovation Hub', short: 'Innovation', path: '/innovation-hub' },
};
const HUB_KEYS = Object.keys(HUBS);

const SERVICE_CATEGORIES = {
  pitch: { label: 'Pitch', plural: 'Pitches' },
  idea: { label: 'Idea', plural: 'Ideas' },
  product: { label: 'Actual product', plural: 'Actual Products' },
};
const SERVICE_CATEGORY_KEYS = Object.keys(SERVICE_CATEGORIES);

const EVIDENCE_TYPES = {
  photo: { label: 'Photo', plural: 'Photos' },
  report: { label: 'Report', plural: 'Reports' },
  video: { label: 'Video', plural: 'Videos' },
  reflection: { label: 'Reflection', plural: 'Reflections' },
};
const EVIDENCE_TYPE_KEYS = Object.keys(EVIDENCE_TYPES);

const STATUSES = {
  draft: 'Draft',
  pending: 'Awaiting approval',
  published: 'Published',
};
const STATUS_KEYS = Object.keys(STATUSES);

const KINDS = {
  post: {
    key: 'post',
    table: 'posts',
    tagTable: 'post_tags',
    fk: 'post_id',
    label: 'Post',
    plural: 'Posts',
    adminPath: '/admin/posts',
    publicPath: '/blog',
  },
  evidence: {
    key: 'evidence',
    table: 'evidence',
    tagTable: 'evidence_tags',
    fk: 'evidence_id',
    label: 'Evidence',
    plural: 'Evidence',
    adminPath: '/admin/evidence',
    publicPath: '/evidence',
  },
};

const GRADES = ['Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12', 'Staff', 'Alumni'];

const SUBJECTS = [
  'English Literature',
  'History',
  'Geography',
  'Economics',
  'Global Politics',
  'Psychology',
  'Philosophy',
  'Biology',
  'Chemistry',
  'Physics',
  'Environmental Science',
  'Mathematics',
  'Computer Science',
  'Design & Technology',
  'Visual Arts',
  'Music',
  'Hindi',
  'World Languages',
];

/** Shown in place of a student's name when consent is not recorded. */
const ANONYMOUS_STUDENT = 'A Woodstock student';

module.exports = {
  HUBS,
  HUB_KEYS,
  SERVICE_CATEGORIES,
  SERVICE_CATEGORY_KEYS,
  EVIDENCE_TYPES,
  EVIDENCE_TYPE_KEYS,
  STATUSES,
  STATUS_KEYS,
  KINDS,
  GRADES,
  SUBJECTS,
  ANONYMOUS_STUDENT,
};
