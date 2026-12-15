import axios from 'axios';
import { API_BASE_URL } from './config';

/**
 * Uses the base url and headers for fetching data.
 */
export default axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-type': 'application/json'
  }
});
