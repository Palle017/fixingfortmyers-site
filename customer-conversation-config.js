// Deliberately inactive, and enabled/endpoint stay that way on the public website. The private API serves its own copy of this
// page with its own settings, because the public site's analytics scripts must never share a host with a customer's messages.
// marketing: shows the public invitation. Leave false until a real phone has opened, sent, been answered and reopened.
// See docs/CUSTOMER-CONVERSATION-UI.md.
window.PT_CUSTOMER_CONVERSATION_CONFIG = {enabled:false, endpoint:'', marketing:false};
