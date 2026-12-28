# Set up single sign-on (SSO)

You need the admin role in Parcelwren and access to your identity provider, such as Okta or
Google Workspace.

1. In Parcelwren, open **Settings > Security > SSO** and choose your provider.
2. Copy the **Entity ID** and the **ACS URL** into the app you created at your provider. In
   Okta, the entity ID goes into the field **Audience URI (SP Entity ID)**.
3. Upload your provider's certificate in Parcelwren and choose **Test sign-in**.
4. When the test works, choose **Turn on SSO**.

If you change the entity ID in Parcelwren later, change it at your provider too. Both must
match exactly, or nobody can sign in with SSO.
