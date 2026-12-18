# Needles Backend

Backend API for Needles e-commerce platform built with Node.js, Express, Prisma, and PostgreSQL.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   Set `META_PIXEL_ID`, `META_ACCESS_TOKEN`, and `META_API_VERSION` in `.env`
   to your Meta Pixel ID, a server-side access token, and a currently supported
   Graph API version. Replace the example placeholders; do not commit the real
   access token.

3. Generate the Prisma client:
   ```bash
   npm run prisma:generate
   ```

4. Run database migrations:
   ```bash
   npm run prisma:migrate
   ```

5. Seed the database:
   ```bash
   npm run seed
   ```

6. Start the development server:
   ```bash
   npm run dev
   ```

## API Endpoints

- **Auth**: `/api/auth`
- **Products**: `/api/products`
- **Categories**: `/api/categories`
- **Orders**: `/api/orders`
- **Customers**: `/api/customers`
- **Reviews**: `/api/reviews`
- **Coupons**: `/api/coupons`
- **Banners**: `/api/banners`
- **Testimonials**: `/api/testimonials`
- **Dashboard**: `/api/dashboard`

## Image upload deployment requirements

Admin image and video uploads use `multipart/form-data` and are stored in Cloudinary.
The backend accepts up to 10 MB per file by default (`UPLOAD_MAX_FILE_SIZE` can
override this in bytes). The reverse proxy must allow the complete multipart
request, including two banner images:

```nginx
location / {
    client_max_body_size 25m;
    proxy_pass http://127.0.0.1:5000;
}
```

Keep the frontend upload budget below the proxy limit. The admin frontend
compresses single images to 800 KB and each of the two optional banner images
to 400 KB, keeping the complete banner multipart request below 1 MB.

## Meta Pixel and Conversions API

Set `NEXT_PUBLIC_META_PIXEL_ID` in the frontend's Vercel environment and set
`META_PIXEL_ID`, `META_ACCESS_TOKEN`, and `META_API_VERSION` on the backend
instance. Use a currently supported Graph API version from Meta's developer
documentation. The access token must remain on the backend. Pixel and server
events are disabled until visitors grant marketing consent; consent preferences
can be changed from Cookie Settings in the storefront footer.

The current storefront checkout supports COD. Online orders are not marked paid
at order creation; an online Purchase event is queued only when the existing
admin payment-verification endpoint transitions a pending payment to completed.
There is no payment-provider callback integration in this repository, so connect
and authenticate the provider's server callback before enabling online payment
methods.

Apply the Prisma migration before deploying backend code:

```bash
npx prisma migrate deploy
npx prisma generate
```

The backend persists consented Purchase and Lead events in the
`MetaConversionEvent` outbox, retries transient CAPI errors, and uses the same
event ID for corresponding browser/server events. Monitor backend logs for
`[meta-capi]` delivery failures and use Meta Events Manager Test Events to
confirm production configuration and event matching.

In Vercel, add `NEXT_PUBLIC_META_PIXEL_ID` for each environment and redeploy.
On AWS, add the three backend variables to the service's environment, apply the
migration, and restart the API. Do not copy real access tokens into this
example file or commit them.
