package org.example.hospital_backend.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;

/** Enregistre InternalKeyFilter sur /internal/* avant la chaîne Spring Security. */
@Configuration
public class InternalSecurityConfig {

    @Bean
    public FilterRegistrationBean<InternalKeyFilter> internalKeyFilter(@Value("${ai.internal-key}") String key) {
        FilterRegistrationBean<InternalKeyFilter> reg = new FilterRegistrationBean<>(new InternalKeyFilter(key));
        reg.addUrlPatterns("/internal/*");
        reg.setOrder(Ordered.HIGHEST_PRECEDENCE + 10);
        reg.setName("internalKeyFilter");
        return reg;
    }
}
