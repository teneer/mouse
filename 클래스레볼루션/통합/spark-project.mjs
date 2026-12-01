import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {getFirestore} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
export const app = initializeApp(
  {
    projectId: "classrevolution-g1a896",
    appId: "1:281557431553:web:fc3b4a780e303b3bda5700",
    apiKey: "AIzaSyDJONfRuPzxFYX-CbuJdOE5njNJA66oCyo",
    authDomain: "classrevolution-g1a896.firebaseapp.com",
  },
  "classroom-spark",
);
export const db = getFirestore(app,"classroom-runtime");
