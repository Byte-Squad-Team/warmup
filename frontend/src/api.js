import axios from "axios";

const http = axios.create({ baseURL: "/api", timeout: 15000 });

let onSignedOut = () => {};
export const setSignedOutHandler = (handler) => { onSignedOut = handler; };

http.interceptors.response.use(
  (response) => response.data,
  (error) => {
    const status = error.response?.status;
    if (status === 401) onSignedOut();
    const failure = new Error(
      error.response?.data?.detail ??
        (error.response ? "Something went wrong. Please try again." : "Cannot reach the server. Check your connection."),
    );
    failure.status = status;
    failure.fields = error.response?.data?.errors ?? {};
    return Promise.reject(failure);
  },
);

export const api = {
  signup: (email, password) => http.post("/auth/signup", { email, password }),
  login: (email, password) => http.post("/auth/login", { email, password }),
  logout: () => http.post("/auth/logout"),
  me: () => http.get("/auth/me"),

  getLists: () => http.get("/lists"),
  createList: (name) => http.post("/lists", { name }),
  renameList: (id, name) => http.put(`/lists/${id}`, { name }),
  deleteList: (id) => http.delete(`/lists/${id}`),

  addItem: (listId, text) => http.post(`/lists/${listId}/items`, { text }),
  editItem: (id, text) => http.put(`/items/${id}`, { text }),
  setDone: (id, done) => http.put(`/items/${id}/done`, { done }),
  deleteItem: (id) => http.delete(`/items/${id}`),
};
