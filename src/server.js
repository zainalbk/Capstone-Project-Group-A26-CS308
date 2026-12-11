require("dotenv").config();
const app = require("./app");

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`Tewiwi Bakehouse API listening on port ${port}`);
});
