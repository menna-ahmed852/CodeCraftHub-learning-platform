// app.js
// Simple REST API for CodeCraftHub: manage courses stored in a JSON file

const express = require('express');
const fs = require('fs').promises;
const path = require('path');

const app = express();
app.use(express.json()); // Built-in body parser for JSON

// Path to the JSON data file
const DATA_FILE = path.join(__dirname, 'courses.json');

// Ensure the data file exists at startup; if not, create it with an empty array
async function ensureDataFileExists() {
  try {
    await fs.access(DATA_FILE);
  } catch (err) {
    // File does not exist yet; create it with an empty array
    await fs.writeFile(DATA_FILE, '[]', 'utf8');
  }
}

// Read all courses from the JSON file
async function readCourses() {
  try {
    const data = await fs.readFile(DATA_FILE, 'utf8');
    const courses = JSON.parse(data);
    if (Array.isArray(courses)) return courses;
    return [];
  } catch (err) {
    // If the file is missing or contains invalid JSON, reset to empty array
    if (err.code === 'ENOENT') {
      await fs.writeFile(DATA_FILE, '[]', 'utf8');
      return [];
    }
    if (err instanceof SyntaxError) {
      await fs.writeFile(DATA_FILE, '[]', 'utf8');
      return [];
    }
    // Re-throw other unexpected errors
    throw err;
  }
}

// Write the entire courses array back to the JSON file
async function writeCourses(courses) {
  await fs.writeFile(DATA_FILE, JSON.stringify(courses, null, 2), 'utf8');
}

// Validate a course payload
// - For both POST and PUT, require: name, description, target_date, status
// - target_date must be in YYYY-MM-DD format
// - status must be one of the allowed values
const ALLOWED_STATUS = ['Not Started', 'In Progress', 'Completed'];

function isValidDateFormat(str) {
  // Validate format YYYY-MM-DD strictly
  if (typeof str !== 'string') return false;
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);

  // Create date in UTC to avoid timezone issues
  const d = new Date(Date.UTC(year, month - 1, day));

  // Check that the components match (e.g., reject 2020-02-31)
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() + 1 !== month ||
    d.getUTCDate() !== day
  ) {
    return false;
  }
  return true;
}

function validateCoursePayload(payload) {
  const errors = [];

  const requiredFields = ['name', 'description', 'target_date', 'status'];
  requiredFields.forEach((field) => {
    if (payload[field] === undefined || payload[field] === null) {
      errors.push(`Missing required field: ${field}`);
    }
  });

  if (payload.name && typeof payload.name !== 'string') {
    errors.push('Field "name" must be a string');
  }
  if (payload.description && typeof payload.description !== 'string') {
    errors.push('Field "description" must be a string');
  }
  if (payload.target_date && !isValidDateFormat(payload.target_date)) {
    errors.push('Field "target_date" must be in format YYYY-MM-DD');
  }
  if (payload.status && !ALLOWED_STATUS.includes(payload.status)) {
    errors.push(`Field "status" must be one of: ${ALLOWED_STATUS.join(', ')}`);
  }

  return errors;
}

// Compute the next ID by taking the max existing id and adding 1
async function getNextId(courses) {
  if (!Array.isArray(courses) || courses.length === 0) return 1;
  const maxId = courses.reduce((max, c) => (typeof c.id === 'number' && c.id > max ? c.id : max), 0);
  return maxId + 1;
}

// Initialize data file on startup
ensureDataFileExists().catch((err) => {
  console.error('Failed to initialize data file:', err);
  process.exit(1);
});

// Create a new course
// Endpoint: POST /api/courses
app.post('/api/courses', async (req, res) => {
  try {
    const payload = req.body;
    const errors = validateCoursePayload(payload);
    if (errors.length > 0) {
      return res.status(400).json({ error: 'Validation failed', details: errors });
    }

    const courses = await readCourses();
    const id = await getNextId(courses);

    const newCourse = {
      id,
      name: payload.name,
      description: payload.description,
      target_date: payload.target_date,
      status: payload.status,
      created_at: new Date().toISOString()
    };

    courses.push(newCourse);
    await writeCourses(courses);

    return res.status(201).json(newCourse);
  } catch (err) {
    console.error('Error creating course:', err);
    return res.status(500).json({ error: 'Internal server error while creating course' });
  }
});

// Get all courses
// Endpoint: GET /api/courses
app.get('/api/courses', async (req, res) => {
  try {
    const courses = await readCourses();
    return res.json(courses);
  } catch (err) {
    console.error('Error reading courses:', err);
    return res.status(500).json({ error: 'Internal server error while reading courses' });
  }
});

// Get a specific course by id
// Endpoint: GET /api/courses/:id
app.get('/api/courses/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid course id' });
    }

    const courses = await readCourses();
    const course = courses.find((c) => c.id === id);
    if (!course) {
      return res.status(404).json({ error: 'Course not found' });
    }

    return res.json(course);
  } catch (err) {
    console.error('Error fetching course:', err);
    return res.status(500).json({ error: 'Internal server error while fetching course' });
  }
});

// Update a course (PUT) - full replace; requires all fields
// Endpoint: PUT /api/courses/:id
app.put('/api/courses/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid course id' });
    }

    const payload = req.body;
    const errors = validateCoursePayload(payload);
    if (errors.length > 0) {
      return res.status(400).json({ error: 'Validation failed', details: errors });
    }

    const courses = await readCourses();
    const index = courses.findIndex((c) => c.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Course not found' });
    }

    // Preserve created_at; update other fields
    const updatedCourse = {
      id,
      name: payload.name,
      description: payload.description,
      target_date: payload.target_date,
      status: payload.status,
      created_at: courses[index].created_at
    };

    courses[index] = updatedCourse;
    await writeCourses(courses);

    return res.json(updatedCourse);
  } catch (err) {
    console.error('Error updating course:', err);
    return res.status(500).json({ error: 'Internal server error while updating course' });
  }
});

// Delete a course
// Endpoint: DELETE /api/courses/:id
app.delete('/api/courses/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      return res.status(400).json({ error: 'Invalid course id' });
    }

    const courses = await readCourses();
    const index = courses.findIndex((c) => c.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Course not found' });
    }

    const deleted = courses.splice(index, 1);
    await writeCourses(courses);

    return res.json({ message: 'Course deleted', course: deleted[0] });
  } catch (err) {
    console.error('Error deleting course:', err);
    return res.status(500).json({ error: 'Internal server error while deleting course' });
  }
});

// Optional health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Start the server on port 5000
const PORT = 5000;
app.listen(PORT, () => {
  console.log(`CodeCraftHub API listening on port ${PORT}`);
});
