import { useState } from "react";
import toast from "react-hot-toast";
import { contactApi } from "../services/api";

const initialState = {
  name: "",
  email: "",
  message: "",
};

const ContactPage = () => {
  const [formData, setFormData] = useState(initialState);
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    try {
      setSubmitting(true);
      await contactApi.submit(formData);
      toast.success("Thanks! We received your message.");
      setFormData(initialState);
    } catch (apiError) {
      const message = apiError.response?.data?.message || "Could not submit your message.";
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="content-card p-4 p-md-5">
      <h1 className="h3 mb-3">Contact Us</h1>
      <p className="muted-text mb-4">
        Have feedback or found hidden charges we should investigate? Send us a message.
      </p>

      <form className="row g-3" onSubmit={handleSubmit}>
        <div className="col-12 col-md-6">
          <label htmlFor="name" className="form-label">
            Name
          </label>
          <input
            id="name"
            name="name"
            type="text"
            className="form-control"
            value={formData.name}
            onChange={handleChange}
            required
          />
        </div>

        <div className="col-12 col-md-6">
          <label htmlFor="email" className="form-label">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            className="form-control"
            value={formData.email}
            onChange={handleChange}
            required
          />
        </div>

        <div className="col-12">
          <label htmlFor="message" className="form-label">
            Message
          </label>
          <textarea
            id="message"
            name="message"
            className="form-control"
            rows="5"
            value={formData.message}
            onChange={handleChange}
            required
          />
        </div>

        <div className="col-12 d-grid d-md-flex justify-content-md-end">
          <button type="submit" className="btn btn-primary px-4" disabled={submitting}>
            {submitting ? "Submitting..." : "Submit"}
          </button>
        </div>
      </form>
    </section>
  );
};

export default ContactPage;
