import axios from 'axios';
import { API_BASE_URL, STATIC_API } from './config';
import { toStaticRequest } from './shared/data/staticApi';

/**
 * Uses the base url and headers for fetching data.
 */
const http = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-type': 'application/json'
  }
});

// The static demo reads each answer from its JSON file under the same base
// (shared/data/staticApi.ts). Other builds add no interceptor.
if (STATIC_API) http.interceptors.request.use(toStaticRequest);

export default http;
